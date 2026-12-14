import { Prisma } from "@prisma/client";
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
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 200) : null;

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
      return badRequest("You must check in before putting your time on hold");
    }
    if (existing.checkOutAt) {
      return conflict("You have already checked out today");
    }
    if (existing.isOnHold) {
      return conflict("Your attendance timer is already on hold");
    }

    const accumulatedSeconds = computeLiveWorkSeconds(existing, now);
    const workDurationMinutes = Math.floor(accumulatedSeconds / 60);
    const history = parseHoldHistory(existing.holdHistory);
    history.push({
      heldAt: now.toISOString(),
      resumedAt: null,
      accumulatedSeconds,
    });

    const updated = await prisma.attendance.update({
      where: { id: existing.id },
      data: {
        isOnHold: true,
        heldAt: now,
        sessionStartedAt: null,
        accumulatedSeconds,
        workDurationMinutes,
        holdHistory: history as unknown as Prisma.InputJsonValue,
        ...(note ? { remarks: note } : {}),
      },
    });

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "ATTENDANCE_HOLD",
      entityType: "Attendance",
      entityId: updated.id,
      afterData: {
        attendanceDate: todayIso,
        heldAt: now.toISOString(),
        accumulatedSeconds,
        workDurationMinutes,
        note,
      },
      req,
    });

    return ok({
      attendance: {
        ...updated,
        attendanceDate: todayIso,
        heldAtLocalTime: formatLocalTime(updated.heldAt, policy.timezone),
        currentDurationSeconds: accumulatedSeconds,
        timezone: policy.timezone,
      },
      holdSummary: {
        heldAtTime: formatLocalTime(updated.heldAt, policy.timezone),
        accumulatedSeconds,
        workDurationMinutes,
        formattedDuration: formatMinutesText(workDurationMinutes),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
