import { EmploymentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, forbidden, handleApiError, notFound, ok } from "@/lib/api-response";
import { isAdminRole, requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getLocalDateString, parseDateOnly } from "@/lib/timezone";
import { updateEmployeeSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;
    const isAdmin = isAdminRole(ctx.role);
    const isSelf = ctx.employeeId === id;

    const employee = await prisma.employeeProfile.findUnique({
      where: { id },
      include: {
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, title: true } },
        defaultShift: { select: { id: true, name: true, code: true, startTime: true, endTime: true } },
        user: { select: { id: true, email: true, role: true, isActive: true, lastLoginAt: true } },
      },
    });

    if (!employee || employee.deletedAt) return notFound("Employee not found");
    if (!isAdmin && !employee.isActive) return notFound("Employee not found");

    if (isAdmin || isSelf) {
      return ok({
        ...employee,
        notes: isAdmin ? employee.notes : undefined,
      });
    }

    // Non-confidential roster summary for peer employees
    return ok({
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      avatarUrl: employee.avatarUrl,
      department: employee.department,
      designation: employee.designation,
      defaultShift: employee.defaultShift,
      employmentStatus: employee.employmentStatus,
      isActive: employee.isActive,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = updateEmployeeSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.employeeProfile.findUnique({
      where: { id },
      include: { user: { select: { id: true, role: true } } },
    });
    if (!existing) return notFound("Employee not found");

    if (existing.userId === admin.userId && parsed.data.role && parsed.data.role !== existing.user.role) {
      return forbidden("You cannot downgrade or alter your own role");
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.data.role) {
        await tx.user.update({
          where: { id: existing.userId },
          data: { role: parsed.data.role },
        });
      }
      return tx.employeeProfile.update({
        where: { id },
        data: {
          fullName: parsed.data.fullName,
          phone: parsed.data.phone,
          avatarUrl: parsed.data.avatarUrl,
          departmentId: parsed.data.departmentId,
          designationId: parsed.data.designationId,
          defaultShiftId: parsed.data.defaultShiftId,
          employmentStatus: parsed.data.employmentStatus,
          notes: parsed.data.notes,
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
      action: "EMPLOYEE_UPDATED",
      entityType: "EmployeeProfile",
      entityId: id,
      beforeData: {
        fullName: existing.fullName,
        departmentId: existing.departmentId,
        designationId: existing.designationId,
        role: existing.user.role,
      },
      afterData: parsed.data,
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;

    const existing = await prisma.employeeProfile.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, role: true } },
        _count: {
          select: {
            attendances: true,
            workReports: true,
            leaveRequests: true,
            correctionRequests: true,
          },
        },
      },
    });

    if (!existing || existing.deletedAt) {
      return notFound("Employee not found");
    }

    if (existing.userId === admin.userId) {
      return forbidden("Administrators cannot delete their own active account");
    }

    const hasHistory =
      existing._count.attendances > 0 ||
      existing._count.workReports > 0 ||
      existing._count.leaveRequests > 0 ||
      existing._count.correctionRequests > 0;

    const now = new Date();
    const todayDate = parseDateOnly(getLocalDateString(now));

    if (!hasHistory) {
      await prisma.user.delete({ where: { id: existing.userId } });
    } else {
      await prisma.$transaction([
        prisma.refreshToken.updateMany({
          where: { userId: existing.userId, revokedAt: null },
          data: { revokedAt: now },
        }),
        prisma.user.update({
          where: { id: existing.userId },
          data: { isActive: false, deactivatedAt: now },
        }),
        prisma.employeeProfile.update({
          where: { id },
          data: {
            isActive: false,
            deactivatedAt: now,
            deletedAt: now,
            employmentStatus: EmploymentStatus.TERMINATED,
          },
        }),
        prisma.employeeRoster.deleteMany({
          where: { employeeId: id, rosterDate: { gte: todayDate } },
        }),
      ]);
    }

    await writeAuditLog({
      actorUserId: admin.userId,
      action: "EMPLOYEE_DELETED",
      entityType: "EmployeeProfile",
      entityId: id,
      beforeData: {
        employeeCode: existing.employeeCode,
        fullName: existing.fullName,
        email: existing.user.email,
      },
      afterData: { mode: hasHistory ? "soft" : "hard" },
      req,
    });

    return ok({
      deleted: true,
      id,
      mode: hasHistory ? "soft" : "hard",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
