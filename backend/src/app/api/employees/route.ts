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
import { hashPassword, isAdminRole, requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { buildExcelResponse } from "@/lib/export-utils";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { createEmployeeSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const isAdmin = isAdminRole(ctx.role);
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const { page, limit, skip } = parsePagination(searchParams, 20, 100);

    const search = searchParams.get("search")?.trim();
    const departmentId = searchParams.get("departmentId")?.trim();
    const statusParam = searchParams.get("isActive");
    const sortBy = searchParams.get("sortBy") || "employeeCode";
    const sortOrder = searchParams.get("sortOrder") === "desc" ? "desc" : "asc";

    const where: Prisma.EmployeeProfileWhereInput = {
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
          user: { select: { email: true, role: true, isActive: true } },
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
              role: e.user.role,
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
                  select: { id: true, email: true, role: true, isActive: true, lastLoginAt: true },
                },
              }
            : {}),
        },
      }),
    ]);

    const sanitized = items.map((emp) => {
      if (isAdmin) return emp;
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
    const body = await req.json().catch(() => null);
    const parsed = createEmployeeSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const data = parsed.data;
    const [existingUser, existingCode] = await Promise.all([
      prisma.user.findUnique({ where: { email: data.email } }),
      prisma.employeeProfile.findUnique({ where: { employeeCode: data.employeeCode } }),
    ]);

    if (existingUser) return conflict("An account with this email already exists");
    if (existingCode) return conflict("Employee ID / code already exists");

    const passwordHash = await hashPassword(data.password);

    const employee = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email,
          passwordHash,
          role: data.role,
          isActive: true,
        },
      });

      return tx.employeeProfile.create({
        data: {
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
          user: { select: { id: true, email: true, role: true, isActive: true } },
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
          defaultShift: { select: { id: true, name: true, code: true, startTime: true, endTime: true } },
        },
      });
    });

    await writeAuditLog({
      actorUserId: admin.userId,
      action: "EMPLOYEE_CREATED",
      entityType: "EmployeeProfile",
      entityId: employee.id,
      afterData: {
        employeeCode: employee.employeeCode,
        fullName: employee.fullName,
        email: data.email,
        role: data.role,
      },
      req,
    });

    return created(employee);
  } catch (err) {
    return handleApiError(err);
  }
}
