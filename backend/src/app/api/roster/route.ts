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
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getActivePolicy } from "@/lib/policy";
import {
  formatDateOnly,
  getLocalDateString,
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
    await requireAuth(req);
    const policy = await getActivePolicy();
    const todayIso = getLocalDateString(new Date(), policy.timezone);

    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const departmentId = searchParams.get("departmentId")?.trim();
    const shiftId = searchParams.get("shiftId")?.trim();
    const employeeId = searchParams.get("employeeId")?.trim();
    const search = searchParams.get("search")?.trim();
    const statusFilter = searchParams.get("status")?.trim();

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
      rosterDate: { gte: startDate, lte: endDate },
      employee: {
        isActive: true,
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
      ...(employeeId ? { employeeId } : {}),
    };

    const [rosters, attendances, holidays] = await Promise.all([
      prisma.employeeRoster.findMany({
        where,
        orderBy: [{ rosterDate: "asc" }, { employee: { fullName: "asc" } }],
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
          attendanceDate: { gte: startDate, lte: endDate },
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
        where: { holidayDate: { gte: startDate, lte: endDate } },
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

        return {
          id: r.id,
          rosterDate: dateIso,
          status: r.status,
          displayStatus,
          holidayTitle,
          scheduledStartTime: r.customStartTime || r.shift.startTime,
          scheduledEndTime: r.customEndTime || r.shift.endTime,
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
      .filter((item) => (!statusFilter ? true : item.displayStatus === statusFilter));

    return ok({
      timezone: policy.timezone,
      today: todayIso,
      from: formatDateOnly(startDate),
      to: formatDateOnly(endDate),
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
    const rawDates = data.rosterDates ?? (data.rosterDate ? [data.rosterDate] : []);
    if (rawDates.length === 0) {
      return badRequest("Either rosterDate or rosterDates is required");
    }

    const uniqueDates = Array.from(new Set(rawDates)).sort();
    const dateObjs = uniqueDates.map(parseDateOnly);

    const [employee, shift, existingRosters, approvedLeaves] = await Promise.all([
      prisma.employeeProfile.findUnique({ where: { id: data.employeeId } }),
      prisma.shift.findUnique({ where: { id: data.shiftId } }),
      prisma.employeeRoster.findMany({
        where: {
          employeeId: data.employeeId,
          rosterDate: { in: dateObjs },
        },
        select: { rosterDate: true },
      }),
      prisma.leaveRequest.findMany({
        where: {
          employeeId: data.employeeId,
          status: "APPROVED",
          startDate: { lte: dateObjs[dateObjs.length - 1] },
          endDate: { gte: dateObjs[0] },
        },
      }),
    ]);

    if (!employee || !employee.isActive) return notFound("Active employee not found");
    if (!shift || !shift.isActive) return notFound("Active shift not found");

    if (existingRosters.length > 0) {
      const conflicts = existingRosters.map((r) => formatDateOnly(r.rosterDate));
      return conflict("Conflicting roster assignments already exist for selected date(s)", {
        conflictingDates: conflicts,
      });
    }

    if (data.status === RosterStatus.SCHEDULED && approvedLeaves.length > 0) {
      const leaveConflicts: string[] = [];
      for (const d of dateObjs) {
        if (approvedLeaves.some((l) => d >= l.startDate && d <= l.endDate)) {
          leaveConflicts.push(formatDateOnly(d));
        }
      }
      if (leaveConflicts.length > 0) {
        return conflict("Employee has approved leave on date(s)", {
          leaveConflicts,
        });
      }
    }

    const createdRosters = await prisma.$transaction(
      dateObjs.map((d) =>
        prisma.employeeRoster.create({
          data: {
            employeeId: data.employeeId,
            shiftId: data.shiftId,
            rosterDate: d,
            customStartTime: data.customStartTime ?? null,
            customEndTime: data.customEndTime ?? null,
            status: data.status,
            notes: data.notes ?? null,
            createdById: admin.userId,
          },
          include: {
            shift: true,
            employee: { select: { id: true, employeeCode: true, fullName: true } },
          },
        }),
      ),
    );

    await writeAuditLog({
      actorUserId: admin.userId,
      action: "ROSTER_CREATED",
      entityType: "EmployeeRoster",
      entityId: createdRosters[0]?.id ?? null,
      afterData: {
        employeeId: data.employeeId,
        shiftId: data.shiftId,
        dates: uniqueDates,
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
