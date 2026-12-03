import { prisma } from "@/lib/prisma";
import { forbidden, handleApiError, notFound, ok } from "@/lib/api-response";
import { isAdminRole, requireAuth } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, formatLocalTime } from "@/lib/timezone";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;

    const record = await prisma.attendance.findUnique({
      where: { id },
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
    if (!isAdminRole(ctx.role) && record.employeeId !== ctx.employeeId) {
      return forbidden("You cannot view another employee's attendance record");
    }

    const policy = await getActivePolicy();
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
