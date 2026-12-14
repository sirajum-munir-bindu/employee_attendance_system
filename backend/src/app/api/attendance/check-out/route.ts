import { AttendanceStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import {
  computeLiveWorkSeconds,
  formatMinutesText,
  parseHoldHistory,
} from "@/lib/attendance-timer";
import { getActivePolicy } from "@/lib/policy";
import { formatLocalTime, getLocalDateString, parseDateOnly } from "@/lib/timezone";

export async function POST(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const body = await req.json().catch(() => ({}));
    const remarks = typeof body?.remarks === "string" ? body.remarks.trim().slice(0, 300) : null;

    const policy = await getActivePolicy(ctx.organizationId);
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

    const totalSeconds = computeLiveWorkSeconds(existing, now);
    const workDurationMinutes = Math.floor(totalSeconds / 60);
    const history = parseHoldHistory(existing.holdHistory);
    if (existing.isOnHold) {
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].resumedAt === null) {
          history[i] = { ...history[i], resumedAt: now.toISOString() };
          break;
        }
      }
    }

    const updated = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        checkOutAt: now,
        accumulatedSeconds: totalSeconds,
        workDurationMinutes,
        isOnHold: false,
        sessionStartedAt: null,
        holdHistory: history as unknown as Prisma.InputJsonValue,
        status: AttendanceStatus.CHECKED_OUT,
        remarks: remarks ?? existing.remarks,
      },
    });

    await writeAuditLog({
      organizationId: ctx.organizationId,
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
        formattedDuration: formatMinutesText(workDurationMinutes),
        status: updated.status,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
