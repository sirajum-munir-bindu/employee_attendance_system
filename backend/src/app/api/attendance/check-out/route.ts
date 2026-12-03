import { AttendanceStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { computeWorkDurationMinutes, getActivePolicy } from "@/lib/policy";
import { formatLocalTime, getLocalDateString, parseDateOnly } from "@/lib/timezone";

export async function POST(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const body = await req.json().catch(() => ({}));
    const remarks = typeof body?.remarks === "string" ? body.remarks.trim().slice(0, 300) : null;

    const policy = await getActivePolicy();
    const now = new Date(); // Authoritative server timestamp
    const todayIso = getLocalDateString(now, policy.timezone);
    const attendanceDate = parseDateOnly(todayIso);

    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_attendanceDate: {
          employeeId: ctx.employeeId,
          attendanceDate,
        },
      },
    });

    if (!existing || !existing.checkInAt) {
      return badRequest("You must check in before checking out");
    }

    if (existing.checkOutAt) {
      return conflict("You have already checked out today");
    }

    const workDurationMinutes = computeWorkDurationMinutes(existing.checkInAt, now);

    const updated = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        checkOutAt: now,
        workDurationMinutes,
        status: AttendanceStatus.CHECKED_OUT,
        remarks: remarks ?? existing.remarks,
      },
    });

    await writeAuditLog({
      actorUserId: ctx.userId,
      action: "ATTENDANCE_CHECK_OUT",
      entityType: "Attendance",
      entityId: updated.id,
      afterData: {
        attendanceDate: todayIso,
        checkOutAt: now.toISOString(),
        workDurationMinutes,
      },
      req,
    });

    const hours = Math.floor(workDurationMinutes / 60);
    const mins = workDurationMinutes % 60;

    return ok({
      attendance: {
        ...updated,
        attendanceDate: todayIso,
        checkInLocalTime: formatLocalTime(updated.checkInAt, policy.timezone),
        checkOutLocalTime: formatLocalTime(updated.checkOutAt, policy.timezone),
        timezone: policy.timezone,
      },
      summary: {
        checkInTime: formatLocalTime(updated.checkInAt, policy.timezone),
        checkOutTime: formatLocalTime(updated.checkOutAt, policy.timezone),
        workDurationMinutes,
        formattedDuration: `${hours}h ${mins}m`,
        status: updated.status,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
