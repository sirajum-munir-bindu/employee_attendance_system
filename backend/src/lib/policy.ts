import { AttendancePolicy } from "@prisma/client";
import { prisma } from "./prisma";
import { DEFAULT_TIMEZONE, diffMinutes, localDateTimeToUtc } from "./timezone";

export async function getActivePolicy(organizationId: string): Promise<AttendancePolicy> {
  const policy = await prisma.attendancePolicy.findFirst({
    where: { organizationId, isActive: true },
    orderBy: { createdAt: "desc" },
  });
  if (policy) return policy;

  return prisma.attendancePolicy.create({
    data: {
      organizationId,
      name: "Standard Office Policy",
      timezone: DEFAULT_TIMEZONE,
      officeStartTime: "09:00",
      officeEndTime: "18:00",
      gracePeriodMinutes: 15,
      lateThresholdMinutes: 15,
      minimumWorkingMinutes: 480,
      workReportDeadlineTime: "23:59",
      allowCheckInBeforeMinutes: 120,
      correctionMaxDaysBack: 14,
      requireCorrectionNote: true,
      weekendDays: [5, 6],
    },
  });
}

export function evaluateCheckInLateness(params: {
  checkInAt: Date;
  attendanceIsoDate: string;
  scheduledStartTime: string;
  graceMinutes: number;
  lateThresholdMinutes: number;
  timezone: string;
}) {
  const scheduledStartUtc = localDateTimeToUtc(
    params.attendanceIsoDate,
    params.scheduledStartTime,
    params.timezone,
  );
  const rawMinutesAfterStart = Math.floor(
    (params.checkInAt.getTime() - scheduledStartUtc.getTime()) / 60000,
  );
  const effectiveThreshold = Math.max(params.graceMinutes, params.lateThresholdMinutes);
  const isLate = rawMinutesAfterStart > effectiveThreshold;
  const lateMinutes = rawMinutesAfterStart > 0 ? rawMinutesAfterStart : 0;

  return {
    scheduledStartUtc,
    isLate,
    lateMinutes: isLate ? lateMinutes : 0,
  };
}

export function computeWorkDurationMinutes(checkInAt: Date | null, checkOutAt: Date | null): number {
  if (!checkInAt || !checkOutAt) return 0;
  return diffMinutes(checkInAt, checkOutAt);
}
