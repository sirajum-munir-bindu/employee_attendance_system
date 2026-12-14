import { OrganizationStatus, Prisma, SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, created, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireSuperAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { assignOrganizationSubscriptionSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    await requireSuperAdmin(req);
    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status")?.trim();

    const where: Prisma.OrganizationSubscriptionWhereInput = { isCurrent: true };
    if (statusParam && statusParam in SubscriptionStatus) {
      where.status = statusParam as SubscriptionStatus;
    }

    const [subscriptions, plans] = await Promise.all([
      prisma.organizationSubscription.findMany({
        where,
        orderBy: [{ expiryDate: "asc" }, { createdAt: "desc" }],
        include: {
          plan: true,
          organization: {
            select: {
              id: true,
              code: true,
              name: true,
              status: true,
              _count: { select: { employees: { where: { deletedAt: null } } } },
            },
          },
        },
      }),
      prisma.subscriptionPlan.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { maxEmployees: "asc" }],
      }),
    ]);

    return ok({
      plans,
      subscriptions: subscriptions.map((s) => ({
        id: s.id,
        organizationId: s.organizationId,
        organizationCode: s.organization.code,
        organizationName: s.organization.name,
        organizationStatus: s.organization.status,
        usedEmployees: s.organization._count.employees,
        planId: s.planId,
        planCode: s.plan.code,
        planName: s.plan.name,
        maxEmployees: s.customEmployeeLimit ?? s.plan.maxEmployees,
        customEmployeeLimit: s.customEmployeeLimit,
        status: s.status,
        startDate: formatDateOnly(s.startDate),
        expiryDate: s.expiryDate ? formatDateOnly(s.expiryDate) : null,
        notes: s.notes,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = assignOrganizationSubscriptionSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const data = parsed.data;
    const [org, plan] = await Promise.all([
      prisma.organization.findUnique({ where: { id: data.organizationId } }),
      prisma.subscriptionPlan.findUnique({ where: { id: data.planId } }),
    ]);
    if (!org) return notFound("Organization not found");
    if (!plan) return notFound("Subscription plan not found");

    const startDate = parseDateOnly(data.startDate);
    const expiryDate = data.expiryDate ? parseDateOnly(data.expiryDate) : null;
    if (expiryDate && expiryDate < startDate) {
      return badRequest("expiryDate cannot be earlier than startDate");
    }

    const createdSub = await prisma.$transaction(async (tx) => {
      await tx.organizationSubscription.updateMany({
        where: { organizationId: org.id, isCurrent: true },
        data: { isCurrent: false },
      });

      const sub = await tx.organizationSubscription.create({
        data: {
          organizationId: org.id,
          planId: plan.id,
          customEmployeeLimit: data.customEmployeeLimit ?? null,
          status: data.status,
          startDate,
          expiryDate,
          isCurrent: true,
          notes: data.notes ?? null,
          assignedById: superAdmin.userId,
        },
        include: { plan: true },
      });

      // Automatically restore EXPIRED org status back to ACTIVE when renewed
      if (
        org.status === OrganizationStatus.EXPIRED &&
        (data.status === SubscriptionStatus.ACTIVE || data.status === SubscriptionStatus.TRIAL)
      ) {
        await tx.organization.update({
          where: { id: org.id },
          data: { status: OrganizationStatus.ACTIVE },
        });
      } else if (data.status === SubscriptionStatus.EXPIRED && org.status === OrganizationStatus.ACTIVE) {
        await tx.organization.update({
          where: { id: org.id },
          data: { status: OrganizationStatus.EXPIRED },
        });
      }

      return sub;
    });

    await writeAuditLog({
      organizationId: org.id,
      actorUserId: superAdmin.userId,
      action: "ORGANIZATION_SUBSCRIPTION_ASSIGNED",
      entityType: "OrganizationSubscription",
      entityId: createdSub.id,
      afterData: {
        organizationCode: org.code,
        planCode: plan.code,
        status: data.status,
        startDate: data.startDate,
        expiryDate: data.expiryDate ?? null,
        customEmployeeLimit: data.customEmployeeLimit ?? null,
      },
      req,
    });

    return created({
      ...createdSub,
      startDate: formatDateOnly(createdSub.startDate),
      expiryDate: createdSub.expiryDate ? formatDateOnly(createdSub.expiryDate) : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
