export interface HoldLogEntry {
  heldAt: string;
  resumedAt: string | null;
  accumulatedSeconds: number;
}

export function parseHoldHistory(raw: unknown): HoldLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is HoldLogEntry =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as HoldLogEntry).heldAt === "string",
  );
}

/**
 * Computes total active office seconds for an attendance record without counting Hold gaps.
 */
export function computeLiveWorkSeconds(
  att: {
    checkInAt: Date | null;
    checkOutAt: Date | null;
    isOnHold: boolean;
    sessionStartedAt: Date | null;
    accumulatedSeconds: number;
    workDurationMinutes: number;
  } | null,
  now: Date = new Date(),
): number {
  if (!att || !att.checkInAt) return 0;
  if (att.checkOutAt) {
    return att.accumulatedSeconds > 0
      ? att.accumulatedSeconds
      : att.workDurationMinutes * 60;
  }
  if (att.isOnHold) {
    return att.accumulatedSeconds;
  }
  const activeStart = att.sessionStartedAt ?? att.checkInAt;
  const elapsed = Math.max(0, Math.floor((now.getTime() - activeStart.getTime()) / 1000));
  return att.accumulatedSeconds + elapsed;
}

export function formatMinutesText(totalMinutes: number): string {
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hrs}h ${mins}m`;
}
