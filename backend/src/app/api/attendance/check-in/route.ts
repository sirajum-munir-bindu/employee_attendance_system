import { AttendanceStatus, Prisma, RosterStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { conflict, handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { evaluateCheckInLateness, getActivePolicy } from "@/lib/policy";
import { notifyAdminsOnEmployeeCheckIn } from "@/lib/push";
import {
  formatLocalTime,
  getLocalDateString,
  parseDateOnly,
} from "@/lib/timezone";

export async function POST(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const body = await req.json().catch(() => ({}));
    const remarks = typeof body?.remarks === "string" ? body.remarks.trim().slice(0, 300) : null;

    const policy = await getActivePolicy(ctx.organizationId);
    const now = new Date(); // Authoritative server timestamp in UTC
    const todayIso = getLocalDateString(now, policy.timezone);
    const attendanceDate = parseDateOnly(todayIso);

    const [employee, rostersToday, holiday, approvedLeave, existing] = await Promise.all([
      prisma.employeeProfile.findFirstOrThrow({
        where: { id: ctx.employeeId, organizationId: ctx.organizationId },
        include: { defaultShift: true, department: { select: { name: true } } },
      }),
      prisma.employeeRoster.findMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          rosterDate: attendanceDate,
        },
        orderBy: { startTime: "asc" },
        include: { shift: true },
      }),
      prisma.holiday.findUnique({
        where: {
          organizationId_holidayDate: {
            organizationId: ctx.organizationId,
            holidayDate: attendanceDate,
          },
        },
      }),
      prisma.leaveRequest.findFirst({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          status: "APPROVED",
          startDate: { lte: attendanceDate },
          endDate: { gte: attendanceDate },
        },
      }),
      prisma.attendance.findUnique({
        where: {
          employeeId_attendanceDate: {
            employeeId: ctx.employeeId,
            attendanceDate,
          },
        },
      }),
    ]);

    const scheduledToday = rostersToday.filter((r) => r.status === RosterStatus.SCHEDULED);
    const roster = scheduledToday[0] ?? rostersToday[0] ?? null;
    const lastRoster = scheduledToday[scheduledToday.length - 1] ?? rostersToday[rostersToday.length - 1] ?? null;

    if (existing?.checkInAt) {
      return conflict("You have already checked in today");
    }

    if (
      approvedLeave ||
      (rostersToday.length > 0 && rostersToday.every((r) => r.status === RosterStatus.ON_LEAVE)) ||
      existing?.status === AttendanceStatus.ON_LEAVE
    ) {
      return conflict("Check-in is blocked because you are on approved leave today");
    }

    const activeShift = roster?.shift ?? employee.defaultShift ?? null;
    const scheduledStartTime =
      roster?.customStartTime || roster?.startTime || activeShift?.startTime || policy.officeStartTime;
    const scheduledEndTime =
      lastRoster?.customEndTime || lastRoster?.endTime || activeShift?.endTime || policy.officeEndTime;

    const lateness = evaluateCheckInLateness({
      checkInAt: now,
      attendanceIsoDate: todayIso,
      scheduledStartTime,
      graceMinutes: activeShift?.graceMinutes ?? policy.gracePeriodMinutes,
      lateThresholdMinutes: activeShift?.lateThresholdMinutes ?? policy.lateThresholdMinutes,
      timezone: policy.timezone,
    });

    const nextStatus = lateness.isLate ? AttendanceStatus.LATE : AttendanceStatus.CHECKED_IN;

    let attendance;
    try {
      attendance = existing
        ? await prisma.attendance.update({
            where: { id: existing.id },
            data: {
              shiftId: activeShift?.id ?? null,
              rosterId: roster?.id ?? null,
              scheduledStartTime,
              scheduledEndTime,
              checkInAt: now,
              accumulatedSeconds: 0,
              isOnHold: false,
              heldAt: null,
              sessionStartedAt: now,
              holdHistory: [],
              isLate: lateness.isLate,
              lateMinutes: lateness.lateMinutes,
              status: nextStatus,
              remarks: remarks ?? existing.remarks,
            },
          })
        : await prisma.attendance.create({
            data: {
              organizationId: ctx.organizationId,
              employeeId: ctx.employeeId,
              shiftId: activeShift?.id ?? null,
              rosterId: roster?.id ?? null,
              attendanceDate,
              scheduledStartTime,
              scheduledEndTime,
              checkInAt: now,
              accumulatedSeconds: 0,
              isOnHold: false,
              heldAt: null,
              sessionStartedAt: now,
              holdHistory: [],
              isLate: lateness.isLate,
              lateMinutes: lateness.lateMinutes,
              status: nextStatus,
              remarks,
            },
          });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return conflict("Duplicate check-in detected for today");
      }
      throw e;
    }

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "ATTENDANCE_CHECK_IN",
      entityType: "Attendance",
      entityId: attendance.id,
      afterData: {
        attendanceDate: todayIso,
        checkInAt: now.toISOString(),
        isLate: lateness.isLate,
        lateMinutes: lateness.lateMinutes,
        isHoliday: Boolean(holiday),
      },
      req,
    });

    const checkInLocalTime = formatLocalTime(attendance.checkInAt, policy.timezone) ?? "";
    await notifyAdminsOnEmployeeCheckIn({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      employeeName: employee.fullName,
      employeeCode: employee.employeeCode,
      departmentName: employee.department?.name ?? null,
      checkInTime: checkInLocalTime,
      attendanceDate: todayIso,
      isLate: lateness.isLate,
      lateMinutes: lateness.lateMinutes,
    });

    return ok({
      attendance: {
        ...attendance,
        attendanceDate: todayIso,
        checkInLocalTime,
        scheduledStartTime,
        scheduledEndTime,
        timezone: policy.timezone,
      },
      confirmation: {
        checkInTime: checkInLocalTime,
        scheduledArrivalTime: scheduledStartTime,
        status: attendance.status,
        isLate: attendance.isLate,
        lateMinutes: attendance.lateMinutes,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
