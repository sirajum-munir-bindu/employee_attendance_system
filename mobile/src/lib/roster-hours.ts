import { formatMinutes } from "@/constants/design";

export interface MinimalRosterSlot {
  rosterDate: string;
  status: string;
  displayStatus?: string;
  holidayTitle?: string | null;
  scheduledStartTime: string;
  scheduledEndTime: string;
  employee?: {
    id: string;
    employeeCode: string;
    fullName: string;
    department?: { name: string };
  };
}

function isCountableScheduledSlot(item: MinimalRosterSlot): boolean {
  if (item.status !== "SCHEDULED") return false;
  if (item.holidayTitle) return false;
  if (
    item.displayStatus === "OFF_DAY" ||
    item.displayStatus === "HOLIDAY" ||
    item.displayStatus === "ON_LEAVE"
  ) {
    return false;
  }
  return true;
}

export interface RosterHourSummary {
  totalMinutes: number;
  formattedHours: string;
  slotCount: number;
  dayCount: number;
}

export interface EmployeeWeeklyHours extends RosterHourSummary {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  departmentName: string;
}

export function addIsoDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function getDhakaTodayIso(): string {
  const now = new Date(Date.now() + 6 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

/**
 * Returns the Saturday-through-Thursday working week containing `anchorIso`.
 * On Friday (day 5), snaps forward to the upcoming Saturday.
 */
export function getSatToThuWeekRange(anchorIso: string): { from: string; to: string } {
  const dow = new Date(`${anchorIso}T12:00:00Z`).getUTCDay();
  const diffToSat = dow === 6 ? 0 : dow === 5 ? 1 : -(dow + 1);
  const sat = addIsoDays(anchorIso, diffToSat);
  return { from: sat, to: addIsoDays(sat, 5) };
}

function parseHm(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (Number.isNaN(h) ? 0 : h) * 60 + (Number.isNaN(m) ? 0 : m);
}

export type ShiftWindowKey = "" | "SHIFT_1" | "SHIFT_2" | "SHIFT_3";

export const SHIFT_FILTER_WINDOWS = [
  {
    key: "SHIFT_1" as const,
    label: "1st Shift (9 AM – 12 PM)",
    shortLabel: "1st Shift (9AM–12PM)",
    startTime: "09:00",
    endTime: "12:00",
  },
  {
    key: "SHIFT_2" as const,
    label: "2nd Shift (12 PM – 3 PM)",
    shortLabel: "2nd Shift (12PM–3PM)",
    startTime: "12:00",
    endTime: "15:00",
  },
  {
    key: "SHIFT_3" as const,
    label: "3rd Shift (3 PM – 6 PM)",
    shortLabel: "3rd Shift (3PM–6PM)",
    startTime: "15:00",
    endTime: "18:00",
  },
];

export function matchesShiftWindow(
  slotStart: string,
  slotEnd: string,
  shiftWindow: string | null | undefined,
): boolean {
  if (!shiftWindow) return true;
  const win = SHIFT_FILTER_WINDOWS.find((w) => w.key === shiftWindow);
  if (!win) return true;
  const s = parseHm(slotStart);
  const e = parseHm(slotEnd);
  return s < parseHm(win.endTime) && e > parseHm(win.startTime);
}

export function formatRosterHours(minutes: number): string {
  if (!minutes || minutes <= 0) return "0h";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return formatMinutes(minutes);
}

function mergeIntervalMinutes(intervals: { start: number; end: number }[]): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  let total = 0;
  let curStart = sorted[0].start;
  let curEnd = sorted[0].end;

  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i];
    if (next.start <= curEnd) {
      curEnd = Math.max(curEnd, next.end);
    } else {
      total += curEnd - curStart;
      curStart = next.start;
      curEnd = next.end;
    }
  }
  total += curEnd - curStart;
  return total;
}

export function summarizeSingleEmployeeRosterHours(
  items: MinimalRosterSlot[],
  shiftWindow?: string | null,
): RosterHourSummary {
  const win = shiftWindow
    ? SHIFT_FILTER_WINDOWS.find((w) => w.key === shiftWindow) ?? null
    : null;
  const winStart = win ? parseHm(win.startTime) : null;
  const winEnd = win ? parseHm(win.endTime) : null;

  const seen = new Set<string>();
  const intervalsByDay = new Map<string, { start: number; end: number }[]>();
  let slotCount = 0;

  for (const item of items) {
    if (!isCountableScheduledSlot(item)) continue;

    let startMin = parseHm(item.scheduledStartTime);
    let endMin = parseHm(item.scheduledEndTime);
    if (winStart !== null && winEnd !== null) {
      startMin = Math.max(startMin, winStart);
      endMin = Math.min(endMin, winEnd);
    }
    if (endMin <= startMin) continue;

    const key = `${item.rosterDate}|${item.scheduledStartTime}|${item.scheduledEndTime}`;
    if (seen.has(key)) continue;
    seen.add(key);

    slotCount += 1;
    const dayIntervals = intervalsByDay.get(item.rosterDate) ?? [];
    dayIntervals.push({ start: startMin, end: endMin });
    intervalsByDay.set(item.rosterDate, dayIntervals);
  }

  let totalMinutes = 0;
  for (const intervals of intervalsByDay.values()) {
    totalMinutes += mergeIntervalMinutes(intervals);
  }

  return {
    totalMinutes,
    formattedHours: formatRosterHours(totalMinutes),
    slotCount,
    dayCount: intervalsByDay.size,
  };
}

export function summarizeWeeklyRosterHoursByEmployee(
  items: MinimalRosterSlot[],
  shiftWindow?: string | null,
): EmployeeWeeklyHours[] {
  const map = new Map<string, MinimalRosterSlot[]>();
  const meta = new Map<
    string,
    { employeeCode: string; fullName: string; departmentName: string }
  >();

  for (const item of items) {
    if (!item.employee) continue;
    const id = item.employee.id;
    const arr = map.get(id) ?? [];
    arr.push(item);
    map.set(id, arr);
    if (!meta.has(id)) {
      meta.set(id, {
        employeeCode: item.employee.employeeCode,
        fullName: item.employee.fullName,
        departmentName: item.employee.department?.name ?? "",
      });
    }
  }

  return Array.from(map.entries())
    .map(([employeeId, empItems]) => {
      const m = meta.get(employeeId)!;
      const summary = summarizeSingleEmployeeRosterHours(empItems, shiftWindow);
      return {
        employeeId,
        employeeCode: m.employeeCode,
        fullName: m.fullName,
        departmentName: m.departmentName,
        ...summary,
      };
    })
    .sort((a, b) => b.totalMinutes - a.totalMinutes || a.fullName.localeCompare(b.fullName));
}
