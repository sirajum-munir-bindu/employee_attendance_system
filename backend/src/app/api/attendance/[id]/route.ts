import { prisma } from "@/lib/prisma";
import { forbidden, handleApiError, notFound, ok } from "@/lib/api-response";
import { isAdminRole, requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, formatLocalTime } from "@/lib/timezone";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;

    const record = await prisma.attendance.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            department: { select: { id: true, name: true } },
            designation: { select: { id: true, title: true } },
          },
        },
        shift: true,
        correctionRequests: {
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!record) return notFound("Attendance record not found");
    if (!isAdminRole(ctx.orgRole) && record.employeeId !== ctx.employeeId) {
      return forbidden("You cannot view another employee's attendance record");
    }

    const policy = await getActivePolicy(ctx.organizationId);
    return ok({
      ...record,
      attendanceDate: formatDateOnly(record.attendanceDate),
      checkInLocalTime: formatLocalTime(record.checkInAt, policy.timezone),
      checkOutLocalTime: formatLocalTime(record.checkOutAt, policy.timezone),
      originalCheckInLocalTime: formatLocalTime(record.originalCheckInAt, policy.timezone),
      originalCheckOutLocalTime: formatLocalTime(record.originalCheckOutAt, policy.timezone),
    });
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

    const existing = await prisma.attendance.findFirst({
      where: { id, organizationId: admin.organizationId },
      include: {
        employee: { select: { employeeCode: true, fullName: true } },
      },
    });
    if (!existing) return notFound("Attendance record not found");

    await prisma.attendance.delete({ where: { id } });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "ATTENDANCE_DELETED",
      entityType: "Attendance",
      entityId: id,
      beforeData: {
        employeeId: existing.employeeId,
        employeeCode: existing.employee.employeeCode,
        fullName: existing.employee.fullName,
        attendanceDate: formatDateOnly(existing.attendanceDate),
        checkInAt: existing.checkInAt,
        checkOutAt: existing.checkOutAt,
        status: existing.status,
      },
      req,
    });

    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
