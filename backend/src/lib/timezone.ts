export const DEFAULT_TIMEZONE = process.env.DEFAULT_TIMEZONE || "Asia/Dhaka";

/**
 * Returns YYYY-MM-DD in the given IANA timezone (default Asia/Dhaka).
 */
export function getLocalDateString(date: Date = new Date(), timeZone = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/**
 * Parses YYYY-MM-DD into a Date normalized at UTC midnight for @db.Date columns.
 */
export function parseDateOnly(isoDate: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    throw new Error(`Invalid ISO date format: ${isoDate}`);
  }
  return new Date(`${isoDate}T00:00:00.000Z`);
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Computes timezone offset in minutes relative to UTC at a rough instant.
 */
function getTimeZoneOffsetMinutes(date: Date, timeZone: string): number {
  const utcStr = date.toLocaleString("en-US", { timeZone: "UTC" });
  const tzStr = date.toLocaleString("en-US", { timeZone });
  return Math.round((new Date(tzStr).getTime() - new Date(utcStr).getTime()) / 60000);
}

/**
 * Converts a local YYYY-MM-DD and HH:mm (in `timeZone`) to an exact UTC Date.
 */
export function localDateTimeToUtc(
  isoDate: string,
  hhmm: string,
  timeZone = DEFAULT_TIMEZONE,
): Date {
  const [hourStr, minStr] = hhmm.split(":");
  const hour = Number(hourStr);
  const min = Number(minStr);
  if (Number.isNaN(hour) || Number.isNaN(min)) {
    throw new Error(`Invalid time format: ${hhmm}`);
  }
  const naiveUtc = new Date(
    `${isoDate}T${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}:00.000Z`,
  );
  const offsetMinutes = getTimeZoneOffsetMinutes(naiveUtc, timeZone);
  return new Date(naiveUtc.getTime() - offsetMinutes * 60000);
}

export function formatLocalTime(date: Date | null | undefined, timeZone = DEFAULT_TIMEZONE): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatLocalDateTime(date: Date | null | undefined, timeZone = DEFAULT_TIMEZONE): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function getLocalDayOfWeek(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00.000Z`).getUTCDay();
}

export function getMonthRange(year: number, month: number): { startDate: Date; endDate: Date } {
  const startIso = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const endIso = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return {
    startDate: parseDateOnly(startIso),
    endDate: parseDateOnly(endIso),
  };
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getWeekDates(anchorIsoDate: string): string[] {
  const dow = getLocalDayOfWeek(anchorIsoDate); // 0=Sun..6=Sat
  const startIso = addDaysIso(anchorIsoDate, -dow);
  return Array.from({ length: 7 }, (_, i) => addDaysIso(startIso, i));
}

export function diffMinutes(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
}
