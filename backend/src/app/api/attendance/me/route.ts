import { AttendanceStatus, RosterStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { computeLiveWorkSeconds } from "@/lib/attendance-timer";
import { getActivePolicy } from "@/lib/policy";
import {
  formatDateOnly,
  formatLocalTime,
  getLocalDateString,
  getMonthRange,
  parseDateOnly,
} from "@/lib/timezone";

export async function GET(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const policy = await getActivePolicy(ctx.organizationId);
    const todayIso = getLocalDateString(new Date(), policy.timezone);
    const todayDate = parseDateOnly(todayIso);

    const { searchParams } = new URL(req.url);
    const monthParam = searchParams.get("month"); // YYYY-MM
    const [yearStr, monthStr] = (monthParam && /^\d{4}-\d{2}$/.test(monthParam)
      ? monthParam
      : todayIso.slice(0, 7)
    ).split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);
    const { startDate, endDate } = getMonthRange(year, month);

    const [
      employee,
      todayAttendance,
      todayRosters,
      todayHoliday,
      todayWorkReport,
      monthAttendances,
      monthRosters,
      monthHolidays,
      monthLeaves,
    ] = await Promise.all([
      prisma.employeeProfile.findFirstOrThrow({
        where: { id: ctx.employeeId, organizationId: ctx.organizationId },
        include: {
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
          defaultShift: true,
        },
      }),
      prisma.attendance.findUnique({
        where: {
          employeeId_attendanceDate: { employeeId: ctx.employeeId, attendanceDate: todayDate },
        },
      }),
      prisma.employeeRoster.findMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          rosterDate: todayDate,
        },
        orderBy: { startTime: "asc" },
        include: { shift: true },
      }),
      prisma.holiday.findUnique({
        where: {
          organizationId_holidayDate: {
            organizationId: ctx.organizationId,
            holidayDate: todayDate,
          },
        },
      }),
      prisma.workReport.findUnique({
        where: {
          employeeId_reportDate: { employeeId: ctx.employeeId, reportDate: todayDate },
        },
        include: { _count: { select: { activities: true } } },
      }),
      prisma.attendance.findMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          attendanceDate: { gte: startDate, lte: endDate },
        },
        orderBy: { attendanceDate: "desc" },
        include: { shift: { select: { name: true, startTime: true, endTime: true } } },
      }),
      prisma.employeeRoster.findMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          rosterDate: { gte: startDate, lte: endDate },
        },
      }),
      prisma.holiday.findMany({
        where: {
          organizationId: ctx.organizationId,
          holidayDate: { gte: startDate, lte: endDate },
        },
      }),
      prisma.leaveRequest.findMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          status: "APPROVED",
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
      }),
    ]);

    const attByDate = new Map(monthAttendances.map((a) => [formatDateOnly(a.attendanceDate), a]));
    const rosterPriority: Record<RosterStatus, number> = {
      SCHEDULED: 4,
      ON_LEAVE: 3,
      HOLIDAY: 2,
      OFF_DAY: 1,
    };
    const rosterByDate = new Map<string, (typeof monthRosters)[number]>();
    for (const r of monthRosters) {
      const key = formatDateOnly(r.rosterDate);
      const prev = rosterByDate.get(key);
      if (!prev || rosterPriority[r.status] > rosterPriority[prev.status]) {
        rosterByDate.set(key, r);
      }
    }
    const holidayByDate = new Map(monthHolidays.map((h) => [formatDateOnly(h.holidayDate), h]));

    let presentDays = 0;
    let lateDays = 0;
    let absentDays = 0;
    let leaveDays = 0;
    let totalWorkingMinutes = 0;

    const calendar: Record<
      string,
      {
        date: string;
        status: string;
        isLate: boolean;
        checkInLocalTime: string | null;
        checkOutLocalTime: string | null;
        workDurationMinutes: number;
        holidayTitle?: string;
      }
    > = {};

    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${yearStr}-${monthStr}-${String(day).padStart(2, "0")}`;
      const dObj = parseDateOnly(iso);
      const att = attByDate.get(iso);
      const ros = rosterByDate.get(iso);
      const hol = holidayByDate.get(iso);
      const onLeave = monthLeaves.some((l) => dObj >= l.startDate && dObj <= l.endDate);

      let status: string = "UNSCHEDULED";
      if (att) {
        status = att.status;
        if (
          att.status === AttendanceStatus.CHECKED_IN ||
          att.status === AttendanceStatus.CHECKED_OUT ||
          att.status === AttendanceStatus.LATE
        ) {
          presentDays++;
        }
        if (att.isLate || att.status === AttendanceStatus.LATE) lateDays++;
        if (att.status === AttendanceStatus.ABSENT) absentDays++;
        if (att.status === AttendanceStatus.ON_LEAVE) leaveDays++;
        totalWorkingMinutes += att.workDurationMinutes;
      } else if (onLeave || ros?.status === RosterStatus.ON_LEAVE) {
        status = AttendanceStatus.ON_LEAVE;
        leaveDays++;
      } else if (hol || ros?.status === RosterStatus.HOLIDAY) {
        status = AttendanceStatus.HOLIDAY;
      } else if (ros?.status === RosterStatus.OFF_DAY) {
        status = "OFF_DAY";
      } else if (ros?.status === RosterStatus.SCHEDULED) {
        status = iso < todayIso ? AttendanceStatus.ABSENT : "SCHEDULED";
        if (iso < todayIso) absentDays++;
      }

      calendar[iso] = {
        date: iso,
        status,
        isLate: att?.isLate ?? false,
        checkInLocalTime: formatLocalTime(att?.checkInAt, policy.timezone),
        checkOutLocalTime: formatLocalTime(att?.checkOutAt, policy.timezone),
        workDurationMinutes: att?.workDurationMinutes ?? 0,
        ...(hol ? { holidayTitle: hol.title } : {}),
      };
    }

    const todayScheduledRosters = todayRosters.filter((r) => r.status === RosterStatus.SCHEDULED);
    const todayRoster = todayScheduledRosters[0] ?? todayRosters[0] ?? null;
    const todayLastRoster =
      todayScheduledRosters[todayScheduledRosters.length - 1] ??
      todayRosters[todayRosters.length - 1] ??
      null;
    const activeShift = todayRoster?.shift ?? employee.defaultShift;
    const scheduledStartTime =
      todayRoster?.customStartTime || todayRoster?.startTime || activeShift?.startTime || policy.officeStartTime;
    const scheduledEndTime =
      todayLastRoster?.customEndTime || todayLastRoster?.endTime || activeShift?.endTime || policy.officeEndTime;

    const now = new Date();
    const todayLiveSeconds = computeLiveWorkSeconds(todayAttendance, now);
    const todayLiveMinutes = Math.floor(todayLiveSeconds / 60);

    const todayStatus =
      todayAttendance?.isOnHold && !todayAttendance?.checkOutAt
        ? "ON_HOLD"
        : (todayAttendance?.status ??
          (todayRoster?.status === RosterStatus.ON_LEAVE
            ? AttendanceStatus.ON_LEAVE
            : todayHoliday
              ? AttendanceStatus.HOLIDAY
              : AttendanceStatus.NOT_CHECKED_IN));

    return ok({
      timezone: policy.timezone,
      today: {
        date: todayIso,
        status: todayStatus,
        isLate: todayAttendance?.isLate ?? false,
        lateMinutes: todayAttendance?.lateMinutes ?? 0,
        scheduledStartTime,
        scheduledEndTime,
        shiftName: activeShift?.name ?? "Standard Office Shift",
        checkInAt: todayAttendance?.checkInAt ?? null,
        checkOutAt: todayAttendance?.checkOutAt ?? null,
        checkInLocalTime: formatLocalTime(todayAttendance?.checkInAt, policy.timezone),
        checkOutLocalTime: formatLocalTime(todayAttendance?.checkOutAt, policy.timezone),
        isOnHold: Boolean(todayAttendance?.isOnHold && !todayAttendance?.checkOutAt),
        heldAt: todayAttendance?.heldAt ?? null,
        heldAtLocalTime: formatLocalTime(todayAttendance?.heldAt, policy.timezone),
        sessionStartedAt: todayAttendance?.sessionStartedAt ?? todayAttendance?.checkInAt ?? null,
        accumulatedSeconds: todayAttendance?.accumulatedSeconds ?? 0,
        currentDurationSeconds: todayLiveSeconds,
        workDurationMinutes: todayAttendance?.checkOutAt
          ? todayAttendance.workDurationMinutes
          : todayLiveMinutes,
        holidayTitle: todayHoliday?.title ?? null,
        workUpdateStatus: todayWorkReport
          ? {
              status: todayWorkReport.status,
              activitiesCount: todayWorkReport._count.activities,
              totalMinutesSpent: todayWorkReport.totalMinutesSpent,
              completionPercentage: todayWorkReport.completionPercentage,
            }
          : {
              status: "NOT_STARTED",
              activitiesCount: 0,
              totalMinutesSpent: 0,
              completionPercentage: 0,
            },
      },
      month: `${yearStr}-${monthStr}`,
      summary: {
        presentDays,
        lateDays,
        absentDays,
        leaveDays,
        totalWorkingMinutes,
        totalWorkingHours: Number((totalWorkingMinutes / 60).toFixed(1)),
      },
      records: monthAttendances.map((a) => ({
        ...a,
        attendanceDate: formatDateOnly(a.attendanceDate),
        checkInLocalTime: formatLocalTime(a.checkInAt, policy.timezone),
        checkOutLocalTime: formatLocalTime(a.checkOutAt, policy.timezone),
      })),
      calendar,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
