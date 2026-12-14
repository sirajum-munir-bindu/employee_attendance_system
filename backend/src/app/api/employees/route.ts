import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  badRequest,
  conflict,
  created,
  handleApiError,
  ok,
  parsePagination,
} from "@/lib/api-response";
import {
  hashPassword,
  isAdminRole,
  requireAdmin,
  requireAuth,
  toLegacyUserRole,
  toOrganizationRole,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { buildExcelResponse } from "@/lib/export-utils";
import {
  assertCanAddEmployee,
  assertTenantEntitiesBelongToOrg,
} from "@/lib/tenant";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { createEmployeeSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const isAdmin = isAdminRole(ctx.orgRole);
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const { page, limit, skip } = parsePagination(searchParams, 20, 100);

    const search = searchParams.get("search")?.trim();
    const departmentId = searchParams.get("departmentId")?.trim();
    const statusParam = searchParams.get("isActive");
    const sortBy = searchParams.get("sortBy") || "employeeCode";
    const sortOrder = searchParams.get("sortOrder") === "desc" ? "desc" : "asc";

    const where: Prisma.EmployeeProfileWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
    };
    if (!isAdmin) {
      where.isActive = true;
    } else if (statusParam === "true" || statusParam === "false") {
      where.isActive = statusParam === "true";
    }
    if (departmentId) where.departmentId = departmentId;
    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: "insensitive" } },
        { employeeCode: { contains: search, mode: "insensitive" } },
        ...(isAdmin ? [{ user: { email: { contains: search, mode: "insensitive" as const } } }] : []),
      ];
    }

    const orderBy: Prisma.EmployeeProfileOrderByWithRelationInput =
      sortBy === "fullName"
        ? { fullName: sortOrder }
        : sortBy === "createdAt"
          ? { createdAt: sortOrder }
          : { employeeCode: sortOrder };

    if (format === "xlsx" && isAdmin) {
      const exportRows = await prisma.employeeProfile.findMany({
        where,
        orderBy,
        take: 5000,
        include: {
          department: { select: { name: true, code: true } },
          designation: { select: { title: true } },
          defaultShift: { select: { name: true, startTime: true, endTime: true } },
          user: { select: { email: true, isActive: true } },
          membership: { select: { role: true, isActive: true } },
        },
      });

      return buildExcelResponse(
        [
          {
            name: "Employees",
            columns: [
              { header: "Employee ID", key: "employeeCode" },
              { header: "Full Name", key: "fullName" },
              { header: "Email", key: "email" },
              { header: "Phone", key: "phone" },
              { header: "Department", key: "department" },
              { header: "Designation", key: "designation" },
              { header: "Role", key: "role" },
              { header: "Default Shift", key: "shift" },
              { header: "Join Date", key: "joinDate" },
              { header: "Employment Status", key: "employmentStatus" },
              { header: "Account Status", key: "accountStatus" },
            ],
            rows: exportRows.map((e) => ({
              employeeCode: e.employeeCode,
              fullName: e.fullName,
              email: e.user.email,
              phone: e.phone ?? "",
              department: `${e.department.name} (${e.department.code})`,
              designation: e.designation.title,
              role: e.membership?.role ?? "EMPLOYEE",
              shift: e.defaultShift
                ? `${e.defaultShift.name} (${e.defaultShift.startTime}-${e.defaultShift.endTime})`
                : "",
              joinDate: formatDateOnly(e.joinDate),
              employmentStatus: e.employmentStatus,
              accountStatus: e.isActive ? "Active" : "Deactivated",
            })),
          },
        ],
        "employees-directory.xlsx",
      );
    }

    const [total, items] = await Promise.all([
      prisma.employeeProfile.count({ where }),
      prisma.employeeProfile.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true, level: true } },
          defaultShift: { select: { id: true, name: true, code: true, startTime: true, endTime: true } },
          ...(isAdmin
            ? {
                user: {
                  select: { id: true, email: true, isActive: true, lastLoginAt: true },
                },
                membership: {
                  select: { id: true, role: true, isActive: true },
                },
              }
            : {}),
        },
      }),
    ]);

    const sanitized = items.map((emp) => {
      if (!isAdmin) {
        return {
          id: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          avatarUrl: emp.avatarUrl,
          department: emp.department,
          designation: emp.designation,
          defaultShift: emp.defaultShift,
          employmentStatus: emp.employmentStatus,
          isActive: emp.isActive,
        };
      }
      const empWithAdmin = emp as typeof emp & {
        user?: { id: string; email: string; isActive: boolean; lastLoginAt: Date | null };
        membership?: { id: string; role: "ORG_ADMIN" | "HR_MANAGER" | "EMPLOYEE"; isActive: boolean } | null;
      };
      const effectiveRole = empWithAdmin.membership
        ? toLegacyUserRole(empWithAdmin.membership.role)
        : "EMPLOYEE";
      return {
        ...emp,
        user: empWithAdmin.user
          ? {
              ...empWithAdmin.user,
              role: effectiveRole,
              orgRole: empWithAdmin.membership?.role ?? "EMPLOYEE",
            }
          : undefined,
      };
    });

    return ok(sanitized, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    await assertCanAddEmployee(admin.organizationId);

    const body = await req.json().catch(() => null);
    const parsed = createEmployeeSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const data = parsed.data;
    await assertTenantEntitiesBelongToOrg(admin.organizationId, {
      departmentId: data.departmentId,
      designationId: data.designationId,
      shiftId: data.defaultShiftId ?? undefined,
    });

    const [existingUser, existingCode] = await Promise.all([
      prisma.user.findUnique({ where: { email: data.email } }),
      prisma.employeeProfile.findUnique({
        where: {
          organizationId_employeeCode: {
            organizationId: admin.organizationId,
            employeeCode: data.employeeCode,
          },
        },
      }),
    ]);

    if (existingCode) return conflict("Employee ID / code already exists in this organization");

    if (existingUser) {
      const existingMembership = await prisma.organizationMembership.findUnique({
        where: {
          userId_organizationId: {
            userId: existingUser.id,
            organizationId: admin.organizationId,
          },
        },
      });
      const existingOrgEmp = await prisma.employeeProfile.findUnique({
        where: {
          organizationId_userId: {
            organizationId: admin.organizationId,
            userId: existingUser.id,
          },
        },
      });
      if (existingMembership || existingOrgEmp) {
        return conflict("A user with this email is already assigned to your organization");
      }
    }

    const orgRole = toOrganizationRole(data.role);
    const legacyRole = toLegacyUserRole(orgRole);
    const passwordHash = existingUser ? null : await hashPassword(data.password);

    const employee = await prisma.$transaction(async (tx) => {
      const user = existingUser
        ? existingUser
        : await tx.user.create({
            data: {
              email: data.email,
              passwordHash: passwordHash!,
              role: legacyRole,
              isActive: true,
            },
          });

      const membership = await tx.organizationMembership.create({
        data: {
          organizationId: admin.organizationId,
          userId: user.id,
          role: orgRole,
          isActive: true,
          isDefault: !existingUser,
        },
      });

      const profile = await tx.employeeProfile.create({
        data: {
          organizationId: admin.organizationId,
          membershipId: membership.id,
          userId: user.id,
          employeeCode: data.employeeCode,
          fullName: data.fullName,
          phone: data.phone ?? null,
          avatarUrl: data.avatarUrl ?? null,
          departmentId: data.departmentId,
          designationId: data.designationId,
          defaultShiftId: data.defaultShiftId ?? null,
          joinDate: parseDateOnly(data.joinDate),
          notes: data.notes ?? null,
          isActive: true,
        },
        include: {
          user: { select: { id: true, email: true, isActive: true } },
          membership: { select: { role: true } },
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
          defaultShift: { select: { id: true, name: true, code: true, startTime: true, endTime: true } },
        },
      });

      return {
        ...profile,
        user: {
          ...profile.user,
          role: toLegacyUserRole(orgRole),
          orgRole,
        },
      };
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "EMPLOYEE_CREATED",
      entityType: "EmployeeProfile",
      entityId: employee.id,
      afterData: {
        employeeCode: employee.employeeCode,
        fullName: employee.fullName,
        email: data.email,
        orgRole,
        linkedExistingUser: Boolean(existingUser),
      },
      req,
    });

    return created(employee);
  } catch (err) {
    return handleApiError(err);
  }
}
