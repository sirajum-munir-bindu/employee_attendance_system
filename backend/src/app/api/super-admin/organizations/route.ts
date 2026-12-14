import {
  OrganizationRole,
  OrganizationStatus,
  Prisma,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  badRequest,
  conflict,
  created,
  handleApiError,
  notFound,
  ok,
  parsePagination,
} from "@/lib/api-response";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import {
  generateNextOrganizationCode,
  provisionDefaultOrgEntities,
  slugifyOrganizationName,
} from "@/lib/tenant";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { createOrganizationSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    await requireSuperAdmin(req);
    const { searchParams } = new URL(req.url);
    const { page, limit, skip } = parsePagination(searchParams, 20, 100);
    const search = searchParams.get("search")?.trim();
    const statusParam = searchParams.get("status")?.trim();

    const where: Prisma.OrganizationWhereInput = {};
    if (statusParam && statusParam in OrganizationStatus) {
      where.status = statusParam as OrganizationStatus;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { code: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { industry: { contains: search, mode: "insensitive" } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.organization.count({ where }),
      prisma.organization.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          subscriptions: {
            where: { isCurrent: true },
            take: 1,
            include: { plan: true },
          },
          memberships: {
            where: { role: OrganizationRole.ORG_ADMIN, isActive: true },
            take: 1,
            include: { user: { select: { id: true, email: true } } },
          },
          _count: {
            select: {
              employees: { where: { deletedAt: null } },
            },
          },
        },
      }),
    ]);

    return ok(
      items.map((org) => {
        const sub = org.subscriptions[0] ?? null;
        const limitVal = sub ? (sub.customEmployeeLimit ?? sub.plan.maxEmployees) : 20;
        return {
          id: org.id,
          code: org.code,
          name: org.name,
          slug: org.slug,
          logoUrl: org.logoUrl,
          email: org.email,
          phone: org.phone,
          address: org.address,
          industry: org.industry,
          status: org.status,
          createdAt: org.createdAt,
          employeeCount: org._count.employees,
          employeeLimit: limitVal,
          adminEmail: org.memberships[0]?.user.email ?? null,
          subscription: sub
            ? {
                id: sub.id,
                planId: sub.planId,
                planCode: sub.plan.code,
                planName: sub.plan.name,
                status: sub.status,
                startDate: formatDateOnly(sub.startDate),
                expiryDate: sub.expiryDate ? formatDateOnly(sub.expiryDate) : null,
                customEmployeeLimit: sub.customEmployeeLimit,
              }
            : null,
        };
      }),
      { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const body = await req.json().catch(() => null);
    if (!body) {
      return badRequest("Invalid JSON request body");
    }

    const parsed = createOrganizationSchema.safeParse(body);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const firstIssue = Object.entries(flat)
        .flatMap(([field, msgs]) => (msgs ?? []).map((m) => `${field}: ${m}`))
        .find(Boolean);
      return badRequest(firstIssue ? `Validation failed (${firstIssue})` : "Validation failed", flat);
    }

    const data = parsed.data;
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: data.planId } });
    if (!plan || !plan.isActive) {
      return notFound("Selected subscription plan not found or inactive");
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: data.adminEmail },
    });

    if (!existingUser && !data.adminPassword) {
      return badRequest("Admin password (minimum 8 characters) is required when creating a new Organization Admin user");
    }

    const passwordHash = !existingUser && data.adminPassword
      ? await hashPassword(data.adminPassword)
      : null;

    const todayIso = new Date().toISOString().slice(0, 10);
    const startDate = parseDateOnly(data.startDate || todayIso);
    const expiryDate = data.expiryDate ? parseDateOnly(data.expiryDate) : null;

    if (expiryDate && expiryDate < startDate) {
      return badRequest("Expiry date must be on or after the subscription start date");
    }

    const result = await prisma.$transaction(
      async (tx) => {
        const code = await generateNextOrganizationCode(tx);
        const slug = slugifyOrganizationName(data.name, code);

        const org = await tx.organization.create({
          data: {
            code,
            name: data.name,
            slug,
            logoUrl: data.logoUrl || null,
            email: data.email || data.adminEmail,
            phone: data.phone || null,
            address: data.address || null,
            industry: data.industry || null,
            status: data.status,
            createdById: superAdmin.userId,
          },
        });

        const seeded = await provisionDefaultOrgEntities(tx, org.id, org.name);

        const subscription = await tx.organizationSubscription.create({
          data: {
            organizationId: org.id,
            planId: plan.id,
            customEmployeeLimit: data.customEmployeeLimit ?? null,
            status: data.subscriptionStatus,
            startDate,
            expiryDate,
            isCurrent: true,
            assignedById: superAdmin.userId,
          },
          include: { plan: true },
        });

        const adminUser = existingUser
          ? existingUser
          : await tx.user.create({
              data: {
                email: data.adminEmail,
                passwordHash: passwordHash!,
                role: "ADMIN",
                isActive: true,
              },
            });

        const membership = await tx.organizationMembership.create({
          data: {
            organizationId: org.id,
            userId: adminUser.id,
            role: OrganizationRole.ORG_ADMIN,
            isActive: true,
            isDefault: !existingUser,
          },
        });

        const empCode = data.adminEmployeeCode || "EMP-1001";
        const employeeProfile = await tx.employeeProfile.create({
          data: {
            organizationId: org.id,
            membershipId: membership.id,
            userId: adminUser.id,
            employeeCode: empCode,
            fullName: data.adminName,
            departmentId: seeded.hrDepartment.id,
            designationId: seeded.adminDesignation.id,
            defaultShiftId: seeded.defaultShift.id,
            joinDate: startDate,
            isActive: true,
          },
        });

        return { org, subscription, adminUser, membership, employeeProfile };
      },
      {
        maxWait: 10000,
        timeout: 20000,
      },
    );

    await writeAuditLog({
      organizationId: result.org.id,
      actorUserId: superAdmin.userId,
      action: "ORGANIZATION_CREATED",
      entityType: "Organization",
      entityId: result.org.id,
      afterData: {
        code: result.org.code,
        name: result.org.name,
        planCode: result.subscription.plan.code,
        adminEmail: result.adminUser.email,
      },
      req,
    });

    return created({
      organization: result.org,
      subscription: result.subscription,
      admin: {
        userId: result.adminUser.id,
        email: result.adminUser.email,
        employeeCode: result.employeeProfile.employeeCode,
        fullName: result.employeeProfile.fullName,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(", ") : "";
      return conflict(
        target
          ? `Duplicate value conflict on: ${target}`
          : "Duplicate organization slug/code or admin employee code",
      );
    }
    return handleApiError(err);
  }
}
