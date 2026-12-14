import { AttendanceStatus, Prisma, RosterStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  badRequest,
  conflict,
  created,
  handleApiError,
  notFound,
  ok,
} from "@/lib/api-response";
import { isAdminRole, requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { buildExcelResponse } from "@/lib/export-utils";
import {
  OFFICE_TIME_SLOTS,
  formatSlot12h,
  matchesShiftWindow,
  summarizeWeeklyRosterHours,
} from "@/lib/office-slots";
import { getActivePolicy } from "@/lib/policy";
import {
  addDaysIso,
  formatDateOnly,
  getLocalDateString,
  getLocalDayOfWeek,
  parseDateOnly,
} from "@/lib/timezone";
import { createRosterSchema } from "@/lib/validators";

function deriveDisplayStatus(params: {
  rosterDateIso: string;
  todayIso: string;
  rosterStatus: RosterStatus;
  attendanceStatus?: AttendanceStatus | null;
  isHoliday: boolean;
}) {
  const { rosterDateIso, todayIso, rosterStatus, attendanceStatus, isHoliday } = params;
  if (attendanceStatus === AttendanceStatus.CHECKED_OUT) return "CHECKED_OUT";
  if (attendanceStatus === AttendanceStatus.CHECKED_IN || attendanceStatus === AttendanceStatus.LATE) {
    return "CHECKED_IN";
  }
  if (attendanceStatus === AttendanceStatus.ON_LEAVE || rosterStatus === RosterStatus.ON_LEAVE) {
    return "ON_LEAVE";
  }
  if (isHoliday || rosterStatus === RosterStatus.HOLIDAY || attendanceStatus === AttendanceStatus.HOLIDAY) {
    return "HOLIDAY";
  }
  if (rosterStatus === RosterStatus.OFF_DAY) {
    return "OFF_DAY";
  }
  if (attendanceStatus === AttendanceStatus.ABSENT || (rosterDateIso < todayIso && rosterStatus === RosterStatus.SCHEDULED)) {
    return "ABSENT";
  }
  return "SCHEDULED";
}

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const isAdmin = isAdminRole(ctx.orgRole);
    const policy = await getActivePolicy(ctx.organizationId);
    const todayIso = getLocalDateString(new Date(), policy.timezone);

    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const departmentId = isAdmin ? searchParams.get("departmentId")?.trim() : undefined;
    const shiftId = searchParams.get("shiftId")?.trim();
    const shiftWindow = searchParams.get("shiftWindow")?.trim();
    const requestedEmployeeId = searchParams.get("employeeId")?.trim();
    const search = isAdmin ? searchParams.get("search")?.trim() : undefined;
    const statusFilter = searchParams.get("status")?.trim();
    const format = searchParams.get("format");

    if (!isAdmin && !ctx.employeeId) {
      return ok({
        timezone: policy.timezone,
        today: todayIso,
        from: fromParam || dateParam || todayIso,
        to: toParam || dateParam || todayIso,
        slots: OFFICE_TIME_SLOTS,
        items: [],
      });
    }

    const effectiveEmployeeId = isAdmin ? requestedEmployeeId : ctx.employeeId!;

    let startDate: Date;
    let endDate: Date;

    if (fromParam && toParam) {
      startDate = parseDateOnly(fromParam);
      endDate = parseDateOnly(toParam);
    } else {
      const targetIso = dateParam || todayIso;
      startDate = parseDateOnly(targetIso);
      endDate = startDate;
    }

    const where: Prisma.EmployeeRosterWhereInput = {
      organizationId: ctx.organizationId,
      rosterDate: { gte: startDate, lte: endDate },
      employee: {
        organizationId: ctx.organizationId,
        isActive: true,
        deletedAt: null,
        ...(departmentId ? { departmentId } : {}),
        ...(search
          ? {
              OR: [
                { fullName: { contains: search, mode: "insensitive" } },
                { employeeCode: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      ...(shiftId ? { shiftId } : {}),
      ...(effectiveEmployeeId ? { employeeId: effectiveEmployeeId } : {}),
    };

    const [rosters, attendances, holidays] = await Promise.all([
      prisma.employeeRoster.findMany({
        where,
        orderBy: [
          { rosterDate: "asc" },
          { startTime: "asc" },
          { employee: { fullName: "asc" } },
        ],
        include: {
          shift: {
            select: { id: true, name: true, code: true, startTime: true, endTime: true },
          },
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              avatarUrl: true,
              department: { select: { id: true, name: true, code: true } },
              designation: { select: { id: true, title: true } },
            },
          },
        },
      }),
      prisma.attendance.findMany({
        where: {
          organizationId: ctx.organizationId,
          attendanceDate: { gte: startDate, lte: endDate },
          ...(effectiveEmployeeId ? { employeeId: effectiveEmployeeId } : {}),
        },
        select: {
          employeeId: true,
          attendanceDate: true,
          status: true,
          isLate: true,
          checkInAt: true,
          checkOutAt: true,
        },
      }),
      prisma.holiday.findMany({
        where: {
          organizationId: ctx.organizationId,
          holidayDate: { gte: startDate, lte: endDate },
        },
        select: { holidayDate: true, title: true },
      }),
    ]);

    const attMap = new Map<string, (typeof attendances)[number]>();
    for (const a of attendances) {
      attMap.set(`${a.employeeId}:${formatDateOnly(a.attendanceDate)}`, a);
    }
    const holidayMap = new Map<string, string>();
    for (const h of holidays) {
      holidayMap.set(formatDateOnly(h.holidayDate), h.title);
    }

    const items = rosters
      .map((r) => {
        const dateIso = formatDateOnly(r.rosterDate);
        const att = attMap.get(`${r.employeeId}:${dateIso}`);
        const holidayTitle = holidayMap.get(dateIso) ?? null;
        const displayStatus = deriveDisplayStatus({
          rosterDateIso: dateIso,
          todayIso,
          rosterStatus: r.status,
          attendanceStatus: att?.status,
          isHoliday: Boolean(holidayTitle),
        });
        const scheduledStartTime = r.customStartTime || r.startTime || r.shift.startTime;
        const scheduledEndTime = r.customEndTime || r.endTime || r.shift.endTime;

        return {
          id: r.id,
          rosterDate: dateIso,
          status: r.status,
          displayStatus,
          holidayTitle,
          scheduledStartTime,
          scheduledEndTime,
          displayTimeRange: `${formatSlot12h(scheduledStartTime)} - ${formatSlot12h(scheduledEndTime)}`,
          notes: r.notes,
          shift: r.shift,
          employee: r.employee,
          attendance: att
            ? {
                status: att.status,
                isLate: att.isLate,
                checkInAt: att.checkInAt,
                checkOutAt: att.checkOutAt,
              }
            : null,
        };
      })
      .filter((item) => (!statusFilter ? true : item.displayStatus === statusFilter))
      .filter((item) =>
        matchesShiftWindow(item.scheduledStartTime, item.scheduledEndTime, shiftWindow),
      );

    if (format === "xlsx" && isAdmin) {
      const exportSlots = OFFICE_TIME_SLOTS.filter((s) =>
        matchesShiftWindow(s.startTime, s.endTime, shiftWindow),
      );
      const DAY_ORDER = [
        { label: "Saturday", dow: 6 },
        { label: "Sunday", dow: 0 },
        { label: "Monday", dow: 1 },
        { label: "Tuesday", dow: 2 },
        { label: "Wednesday", dow: 3 },
        { label: "Thursday", dow: 4 },
      ];
      const timetableRows = DAY_ORDER.map((dayObj) => {
        const row: Record<string, unknown> = { day: dayObj.label };
        for (const slot of exportSlots) {
          const key = `${slot.startTime}_${slot.endTime}`;
          const names = Array.from(
            new Set(
              items
                .filter((it) => {
                  const d = new Date(`${it.rosterDate}T12:00:00Z`).getUTCDay();
                  return (
                    d === dayObj.dow &&
                    it.scheduledStartTime === slot.startTime &&
                    it.scheduledEndTime === slot.endTime
                  );
                })
                .map((it) => it.employee.fullName),
            ),
          );
          row[key] = names.join(", ");
        }
        return row;
      });

      const DAY_NAMES = [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ];

      const weeklySummary = summarizeWeeklyRosterHours(items, shiftWindow);

      return buildExcelResponse(
        [
          {
            name: "Weekly Timetable",
            columns: [
              { header: "Day", key: "day", width: 14 },
              ...exportSlots.map((s) => ({
                header: s.label,
                key: `${s.startTime}_${s.endTime}`,
                width: 20,
              })),
            ],
            rows: timetableRows,
          },
          {
            name: "Weekly Hours",
            columns: [
              { header: "Employee ID", key: "employeeCode" },
              { header: "Employee Name", key: "fullName" },
              { header: "Department", key: "departmentName" },
              { header: "Working Days", key: "dayCount" },
              { header: "Assigned Slots", key: "slotCount" },
              { header: "Weekly Total Hours", key: "formattedHours" },
              { header: "Total Hours (Decimal)", key: "decimalHours" },
            ],
            rows: weeklySummary.map((w) => ({
              employeeCode: w.employeeCode,
              fullName: w.fullName,
              departmentName: w.departmentName,
              dayCount: w.dayCount,
              slotCount: w.slotCount,
              formattedHours: w.formattedHours,
              decimalHours: w.decimalHours,
            })),
          },
          {
            name: "Roster Slots Detail",
            columns: [
              { header: "Day", key: "day" },
              { header: "Date", key: "date" },
              { header: "Employee ID", key: "employeeCode" },
              { header: "Employee Name", key: "fullName" },
              { header: "Department", key: "department" },
              { header: "Designation", key: "designation" },
              { header: "Office Slot", key: "slot" },
              { header: "Roster Status", key: "rosterStatus" },
              { header: "Live Status", key: "displayStatus" },
            ],
            rows: items.map((it) => {
              const dow = new Date(`${it.rosterDate}T12:00:00Z`).getUTCDay();
              return {
                day: DAY_NAMES[dow],
                date: it.rosterDate,
                employeeCode: it.employee.employeeCode,
                fullName: it.employee.fullName,
                department: it.employee.department.name,
                designation: it.employee.designation.title,
                slot: it.displayTimeRange,
                rosterStatus: it.status,
                displayStatus: it.displayStatus,
              };
            }),
          },
        ],
        "office-roster-timetable.xlsx",
      );
    }

    return ok({
      timezone: policy.timezone,
      today: todayIso,
      from: formatDateOnly(startDate),
      to: formatDateOnly(endDate),
      slots: OFFICE_TIME_SLOTS,
      items,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = createRosterSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const data = parsed.data;
    const isWeeklyRecurring = Boolean(data.daysOfWeek && data.daysOfWeek.length > 0);
    let rawDates: string[] = [];

    if (isWeeklyRecurring && data.daysOfWeek) {
      const policy = await getActivePolicy(admin.organizationId);
      const todayIso = getLocalDateString(new Date(), policy.timezone);
      const daySet = new Set(data.daysOfWeek);
      for (let offset = -6; offset <= 28; offset++) {
        const iso = addDaysIso(todayIso, offset);
        if (daySet.has(getLocalDayOfWeek(iso))) {
          rawDates.push(iso);
        }
      }
    } else {
      rawDates = data.rosterDates ?? (data.rosterDate ? [data.rosterDate] : []);
    }

    if (rawDates.length === 0) {
      return badRequest("Either rosterDate, rosterDates, or daysOfWeek is required");
    }

    const uniqueDates = Array.from(new Set(rawDates)).sort();
    const dateObjs = uniqueDates.map(parseDateOnly);

    const [employee, shift, approvedLeaves] = await Promise.all([
      prisma.employeeProfile.findFirst({
        where: { id: data.employeeId, organizationId: admin.organizationId, deletedAt: null },
      }),
      prisma.shift.findFirst({
        where: { id: data.shiftId, organizationId: admin.organizationId },
      }),
      prisma.leaveRequest.findMany({
        where: {
          organizationId: admin.organizationId,
          employeeId: data.employeeId,
          status: "APPROVED",
          startDate: { lte: dateObjs[dateObjs.length - 1] },
          endDate: { gte: dateObjs[0] },
        },
      }),
    ]);

    if (!employee || !employee.isActive) return notFound("Active employee not found");
    if (!shift || !shift.isActive) return notFound("Active shift not found");

    const slotsToAssign =
      data.slots ??
      [
        {
          startTime: data.startTime || data.customStartTime || shift.startTime,
          endTime: data.endTime || data.customEndTime || shift.endTime,
        },
      ];

    for (const s of slotsToAssign) {
      if (s.endTime <= s.startTime) {
        return badRequest(`End time (${s.endTime}) must be after start time (${s.startTime})`);
      }
    }

    if (data.status === RosterStatus.SCHEDULED && approvedLeaves.length > 0) {
      const leaveConflicts: string[] = [];
      for (const d of dateObjs) {
        if (approvedLeaves.some((l) => d >= l.startDate && d <= l.endDate)) {
          leaveConflicts.push(formatDateOnly(d));
        }
      }
      if (leaveConflicts.length > 0) {
        return conflict("Employee has approved leave on date(s)", { leaveConflicts });
      }
    }

    const existingRosters = await prisma.employeeRoster.findMany({
      where: {
        organizationId: admin.organizationId,
        employeeId: data.employeeId,
        rosterDate: { in: dateObjs },
      },
      select: { rosterDate: true, startTime: true, endTime: true },
    });

    const existingKeys = new Set(
      existingRosters.map(
        (e) => `${formatDateOnly(e.rosterDate)}|${e.startTime}|${e.endTime}`,
      ),
    );

    if (!isWeeklyRecurring) {
      const conflicts: string[] = [];
      for (const d of uniqueDates) {
        for (const s of slotsToAssign) {
          if (existingKeys.has(`${d}|${s.startTime}|${s.endTime}`)) {
            conflicts.push(`${d} (${s.startTime}-${s.endTime})`);
          }
        }
      }
      if (conflicts.length > 0) {
        return conflict("Conflicting roster assignments already exist for selected slot(s)", {
          conflictingSlots: conflicts,
        });
      }
    }

    const recordsToCreate = dateObjs.flatMap((d, idx) =>
      slotsToAssign
        .filter((s) => !existingKeys.has(`${uniqueDates[idx]}|${s.startTime}|${s.endTime}`))
        .map((s) => ({
          organizationId: admin.organizationId,
          employeeId: data.employeeId,
          shiftId: data.shiftId,
          rosterDate: d,
          startTime: s.startTime,
          endTime: s.endTime,
          customStartTime: data.customStartTime ?? null,
          customEndTime: data.customEndTime ?? null,
          status: data.status,
          notes: data.notes ?? null,
          createdById: admin.userId,
        })),
    );

    if (recordsToCreate.length === 0) {
      return conflict("Selected slot(s) are already assigned for this employee");
    }

    const createdRosters = await prisma.$transaction(
      recordsToCreate.map((rec) =>
        prisma.employeeRoster.create({
          data: rec,
          include: {
            shift: true,
            employee: { select: { id: true, employeeCode: true, fullName: true } },
          },
        }),
      ),
    );

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "ROSTER_CREATED",
      entityType: "EmployeeRoster",
      entityId: createdRosters[0]?.id ?? null,
      afterData: {
        employeeId: data.employeeId,
        shiftId: data.shiftId,
        dates: uniqueDates,
        slots: slotsToAssign,
        status: data.status,
      },
      req,
    });

    return created({
      count: createdRosters.length,
      items: createdRosters.map((r) => ({
        ...r,
        rosterDate: formatDateOnly(r.rosterDate),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
