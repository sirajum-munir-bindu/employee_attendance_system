import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { formatSlot12h } from "@/lib/office-slots";
import { getActivePolicy } from "@/lib/policy";
import { addDaysIso, formatDateOnly, getLocalDateString, parseDateOnly } from "@/lib/timezone";

export async function GET(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const policy = await getActivePolicy(ctx.organizationId);
    const todayIso = getLocalDateString(new Date(), policy.timezone);
    const { searchParams } = new URL(req.url);

    const fromIso = searchParams.get("from") || todayIso;
    const toIso = searchParams.get("to") || addDaysIso(fromIso, 6);

    const [rosters, holidays, attendances] = await Promise.all([
      prisma.employeeRoster.findMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          rosterDate: { gte: parseDateOnly(fromIso), lte: parseDateOnly(toIso) },
        },
        orderBy: [{ rosterDate: "asc" }, { startTime: "asc" }],
        include: {
          shift: {
            select: { id: true, name: true, code: true, startTime: true, endTime: true },
          },
        },
      }),
      prisma.holiday.findMany({
        where: {
          organizationId: ctx.organizationId,
          holidayDate: { gte: parseDateOnly(fromIso), lte: parseDateOnly(toIso) },
        },
      }),
      prisma.attendance.findMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          attendanceDate: { gte: parseDateOnly(fromIso), lte: parseDateOnly(toIso) },
        },
        select: { attendanceDate: true, status: true },
      }),
    ]);

    const holidayMap = new Map(holidays.map((h) => [formatDateOnly(h.holidayDate), h.title]));
    const attStatusMap = new Map(
      attendances.map((a) => [formatDateOnly(a.attendanceDate), a.status]),
    );

    return ok({
      timezone: policy.timezone,
      today: todayIso,
      from: fromIso,
      to: toIso,
      items: rosters.map((r) => {
        const iso = formatDateOnly(r.rosterDate);
        const start = r.customStartTime || r.startTime || r.shift.startTime;
        const end = r.customEndTime || r.endTime || r.shift.endTime;
        const holidayTitle = holidayMap.get(iso) ?? null;
        const attStatus = attStatusMap.get(iso);
        let displayStatus: string = r.status;
        if (attStatus === "ON_LEAVE" || r.status === "ON_LEAVE") {
          displayStatus = "ON_LEAVE";
        } else if (holidayTitle || attStatus === "HOLIDAY" || r.status === "HOLIDAY") {
          displayStatus = "HOLIDAY";
        }
        return {
          id: r.id,
          rosterDate: iso,
          status: r.status,
          displayStatus,
          holidayTitle,
          scheduledStartTime: start,
          scheduledEndTime: end,
          displayTimeRange: `${formatSlot12h(start)} - ${formatSlot12h(end)}`,
          shift: r.shift,
          notes: r.notes,
        };
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
