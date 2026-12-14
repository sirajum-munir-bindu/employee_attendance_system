import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { formatMinutesText, parseHoldHistory } from "@/lib/attendance-timer";
import { getActivePolicy } from "@/lib/policy";
import { formatLocalTime, getLocalDateString, parseDateOnly } from "@/lib/timezone";

export async function POST(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const policy = await getActivePolicy(ctx.organizationId);
    const now = new Date();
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
      return badRequest("You must check in before starting your timer");
    }
    if (existing.checkOutAt) {
      return conflict("You have already checked out today");
    }
    if (!existing.isOnHold) {
      return conflict("Your attendance timer is already running");
    }

    const history = parseHoldHistory(existing.holdHistory);
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].resumedAt === null) {
        history[i] = { ...history[i], resumedAt: now.toISOString() };
        break;
      }
    }

    const updated = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        isOnHold: false,
        sessionStartedAt: now,
        holdHistory: history as unknown as Prisma.InputJsonValue,
      },
    });

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "ATTENDANCE_RESUME",
      entityType: "Attendance",
      entityId: updated.id,
      afterData: {
        attendanceDate: todayIso,
        resumedAt: now.toISOString(),
        accumulatedSeconds: updated.accumulatedSeconds,
        workDurationMinutes: updated.workDurationMinutes,
      },
      req,
    });

    return ok({
      attendance: {
        ...updated,
        attendanceDate: todayIso,
        currentDurationSeconds: updated.accumulatedSeconds,
        timezone: policy.timezone,
      },
      resumeSummary: {
        resumedAtTime: formatLocalTime(now, policy.timezone),
        accumulatedSeconds: updated.accumulatedSeconds,
        workDurationMinutes: updated.workDurationMinutes,
        formattedDuration: formatMinutesText(updated.workDurationMinutes),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
