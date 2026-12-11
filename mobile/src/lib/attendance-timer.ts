import { useEffect, useState } from "react";

export interface AttendanceTimerFields {
  checkInAt: string | null;
  checkOutAt: string | null;
  isOnHold?: boolean;
  sessionStartedAt?: string | null;
  accumulatedSeconds?: number;
  currentDurationSeconds?: number;
  workDurationMinutes?: number;
}

export function formatSecondsHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function computeElapsedWorkSeconds(
  today: AttendanceTimerFields | undefined | null,
  nowMs: number = Date.now(),
): number {
  if (!today || !today.checkInAt) return 0;

  if (today.checkOutAt) {
    if (typeof today.currentDurationSeconds === "number" && today.currentDurationSeconds > 0) {
      return today.currentDurationSeconds;
    }
    return (today.workDurationMinutes ?? 0) * 60;
  }

  const banked = today.accumulatedSeconds ?? 0;
  if (today.isOnHold) {
    return banked;
  }

  const startIso = today.sessionStartedAt || today.checkInAt;
  const startMs = new Date(startIso).getTime();
  if (Number.isNaN(startMs)) {
    return today.currentDurationSeconds ?? banked;
  }

  return banked + Math.max(0, Math.floor((nowMs - startMs) / 1000));
}

export function useLiveAttendanceSeconds(
  today: AttendanceTimerFields | undefined | null,
): number {
  const isRunning = Boolean(today?.checkInAt && !today?.checkOutAt && !today?.isOnHold);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const syncTimer = setTimeout(() => {
      setNowMs(Date.now());
    }, 0);
    if (!isRunning) {
      return () => clearTimeout(syncTimer);
    }
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearTimeout(syncTimer);
      clearInterval(id);
    };
  }, [isRunning, today?.checkInAt, today?.checkOutAt, today?.isOnHold, today?.sessionStartedAt, today?.accumulatedSeconds]);

  return computeElapsedWorkSeconds(today, nowMs);
}
