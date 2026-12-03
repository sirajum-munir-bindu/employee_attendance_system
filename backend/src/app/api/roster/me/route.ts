import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";
import { addDaysIso, formatDateOnly, getLocalDateString, parseDateOnly } from "@/lib/timezone";

export async function GET(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const policy = await getActivePolicy();
    const todayIso = getLocalDateString(new Date(), policy.timezone);
    const { searchParams } = new URL(req.url);

    const fromIso = searchParams.get("from") || todayIso;
    const toIso = searchParams.get("to") || addDaysIso(fromIso, 6);

    const [rosters, holidays] = await Promise.all([
      prisma.employeeRoster.findMany({
        where: {
          employeeId: ctx.employeeId,
          rosterDate: { gte: parseDateOnly(fromIso), lte: parseDateOnly(toIso) },
        },
        orderBy: { rosterDate: "asc" },
        include: {
          shift: {
            select: { id: true, name: true, code: true, startTime: true, endTime: true },
          },
        },
      }),
      prisma.holiday.findMany({
        where: { holidayDate: { gte: parseDateOnly(fromIso), lte: parseDateOnly(toIso) } },
      }),
    ]);

    const holidayMap = new Map(holidays.map((h) => [formatDateOnly(h.holidayDate), h.title]));

    return ok({
      timezone: policy.timezone,
      today: todayIso,
      from: fromIso,
      to: toIso,
      items: rosters.map((r) => {
        const iso = formatDateOnly(r.rosterDate);
        return {
          id: r.id,
          rosterDate: iso,
          status: r.status,
          holidayTitle: holidayMap.get(iso) ?? null,
          scheduledStartTime: r.customStartTime || r.shift.startTime,
          scheduledEndTime: r.customEndTime || r.shift.endTime,
          shift: r.shift,
          notes: r.notes,
        };
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
