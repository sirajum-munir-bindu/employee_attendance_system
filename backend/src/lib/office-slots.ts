export interface OfficeTimeSlot {
  startTime: string; // 24h HH:mm
  endTime: string;   // 24h HH:mm
  label: string;     // Exact display label matching office schedule table
}

export const OFFICE_TIME_SLOTS: OfficeTimeSlot[] = [
  { startTime: "09:00", endTime: "09:30", label: "9:00 - 9:30" },
  { startTime: "09:30", endTime: "10:00", label: "9:30 - 10:00" },
  { startTime: "10:00", endTime: "10:30", label: "10:00 - 10:30" },
  { startTime: "10:30", endTime: "11:00", label: "10:30 - 11:00" },
  { startTime: "11:00", endTime: "11:30", label: "11:00 - 11:30" },
  { startTime: "11:30", endTime: "12:00", label: "11:30 - 12:00" },
  { startTime: "12:00", endTime: "12:30", label: "12:00 - 12:30" },
  { startTime: "12:30", endTime: "13:00", label: "12:30 - 1:00" },
  { startTime: "13:00", endTime: "13:30", label: "1:00 - 1:30" },
  { startTime: "13:30", endTime: "14:00", label: "1:30 - 2:00" },
  { startTime: "14:00", endTime: "14:30", label: "2:00 - 2:30" },
  { startTime: "14:30", endTime: "15:00", label: "2:30 - 3:00" },
  { startTime: "15:00", endTime: "15:30", label: "3:00 - 3:30" },
  { startTime: "15:30", endTime: "16:00", label: "3:30 - 4:00" },
  { startTime: "16:00", endTime: "18:00", label: "4:00 - 6:00" },
];

export type ShiftWindowKey = "" | "SHIFT_1" | "SHIFT_2" | "SHIFT_3";

export const SHIFT_FILTER_WINDOWS = [
  {
    key: "SHIFT_1" as const,
    label: "1st Shift (9 AM – 12 PM)",
    shortLabel: "1st: 9AM–12PM",
    startTime: "09:00",
    endTime: "12:00",
  },
  {
    key: "SHIFT_2" as const,
    label: "2nd Shift (12 PM – 3 PM)",
    shortLabel: "2nd: 12PM–3PM",
    startTime: "12:00",
    endTime: "15:00",
  },
  {
    key: "SHIFT_3" as const,
    label: "3rd Shift (3 PM – 6 PM)",
    shortLabel: "3rd: 3PM–6PM",
    startTime: "15:00",
    endTime: "18:00",
  },
];

export function formatSlot12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  if (Number.isNaN(h)) return hhmm;
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${mStr}`;
}

export interface RosterHourItem {
  rosterDate: string;
  status: string;
  displayStatus?: string;
  holidayTitle?: string | null;
  scheduledStartTime: string;
  scheduledEndTime: string;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    department: { name: string };
  };
}

function isScheduledWorkingSlot(item: {
  status: string;
  displayStatus?: string;
  holidayTitle?: string | null;
}): boolean {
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

export interface WeeklyEmployeeHours {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  departmentName: string;
  totalMinutes: number;
  formattedHours: string;
  decimalHours: number;
  slotCount: number;
  dayCount: number;
}

function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function matchesShiftWindow(
  slotStart: string,
  slotEnd: string,
  shiftWindow: string | null | undefined,
): boolean {
  if (!shiftWindow) return true;
  const win = SHIFT_FILTER_WINDOWS.find((w) => w.key === shiftWindow);
  if (!win) return true;
  const s = parseTimeToMinutes(slotStart);
  const e = parseTimeToMinutes(slotEnd);
  return s < parseTimeToMinutes(win.endTime) && e > parseTimeToMinutes(win.startTime);
}

export function formatMinutesAsHours(totalMinutes: number): string {
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (mins === 0) return `${hrs}h`;
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${mins}m`;
}

/**
 * Aggregates scheduled weekly roster duration per employee.
 */
export function summarizeWeeklyRosterHours(items: RosterHourItem[]): WeeklyEmployeeHours[] {
  const map = new Map<
    string,
    {
      employeeId: string;
      employeeCode: string;
      fullName: string;
      departmentName: string;
      totalMinutes: number;
      slotCount: number;
      days: Set<string>;
      seenIntervals: Set<string>;
    }
  >();

  for (const item of items) {
    let entry = map.get(item.employee.id);
    if (!entry) {
      entry = {
        employeeId: item.employee.id,
        employeeCode: item.employee.employeeCode,
        fullName: item.employee.fullName,
        departmentName: item.employee.department.name,
        totalMinutes: 0,
        slotCount: 0,
        days: new Set<string>(),
        seenIntervals: new Set<string>(),
      };
      map.set(item.employee.id, entry);
    }

    if (!isScheduledWorkingSlot(item)) continue;

    const intervalKey = `${item.rosterDate}|${item.scheduledStartTime}|${item.scheduledEndTime}`;
    if (entry.seenIntervals.has(intervalKey)) continue;
    entry.seenIntervals.add(intervalKey);

    const mins = Math.max(
      0,
      parseTimeToMinutes(item.scheduledEndTime) - parseTimeToMinutes(item.scheduledStartTime),
    );
    entry.totalMinutes += mins;
    entry.slotCount += 1;
    entry.days.add(item.rosterDate);
  }

  return Array.from(map.values())
    .map((e) => ({
      employeeId: e.employeeId,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      departmentName: e.departmentName,
      totalMinutes: e.totalMinutes,
      formattedHours: formatMinutesAsHours(e.totalMinutes),
      decimalHours: Number((e.totalMinutes / 60).toFixed(2)),
      slotCount: e.slotCount,
      dayCount: e.days.size,
    }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes || a.fullName.localeCompare(b.fullName));
}
