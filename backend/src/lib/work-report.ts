import { WorkReport, WorkReportStatus, WorkTaskStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { getActivePolicy } from "./policy";
import { localDateTimeToUtc } from "./timezone";

export async function getOrCreateWorkReport(
  organizationId: string,
  employeeId: string,
  dateIso: string,
  reportDate: Date,
) {
  const existing = await prisma.workReport.findUnique({
    where: {
      employeeId_reportDate: { employeeId, reportDate },
    },
  });
  if (existing) return existing;

  const policy = await getActivePolicy(organizationId);
  const submissionDeadlineAt = localDateTimeToUtc(
    dateIso,
    policy.workReportDeadlineTime,
    policy.timezone,
  );

  return prisma.workReport.create({
    data: {
      organizationId,
      employeeId,
      reportDate,
      status: WorkReportStatus.DRAFT,
      submissionDeadlineAt,
    },
  });
}

export async function recalculateWorkReport(workReportId: string) {
  const activities = await prisma.workActivity.findMany({
    where: { workReportId },
  });

  const totalMinutesSpent = activities.reduce((sum, a) => sum + a.timeSpentMinutes, 0);
  const completionPercentage =
    activities.length === 0
      ? 0
      : Math.round(
          activities.reduce((sum, a) => sum + a.completionPercentage, 0) / activities.length,
        );

  return prisma.workReport.update({
    where: { id: workReportId },
    data: { totalMinutesSpent, completionPercentage },
    include: {
      activities: { orderBy: { createdAt: "desc" } },
    },
  });
}

export function canEmployeeEditReport(report: WorkReport, now = new Date()): {
  allowed: boolean;
  reason?: string;
} {
  if (report.status === WorkReportStatus.LOCKED) {
    return {
      allowed: false,
      reason: "This work report is locked by an administrator.",
    };
  }
  if (report.isUnlockedByAdmin || report.status === WorkReportStatus.UNLOCKED) {
    return { allowed: true };
  }
  if (report.status === WorkReportStatus.SUBMITTED) {
    if (report.submissionDeadlineAt && now <= report.submissionDeadlineAt) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: "Submission deadline has passed. Ask an administrator to unlock this report.",
    };
  }
  if (report.submissionDeadlineAt && now > report.submissionDeadlineAt) {
    return {
      allowed: false,
      reason: "Daily submission deadline has passed. Ask an administrator to unlock editing.",
    };
  }
  return { allowed: true };
}

export function summarizeActivities<T extends { status: WorkTaskStatus; timeSpentMinutes: number }>(
  activities: T[],
) {
  const completedCount = activities.filter((a) => a.status === WorkTaskStatus.COMPLETED).length;
  const pendingCount = activities.filter((a) => a.status !== WorkTaskStatus.COMPLETED).length;
  const totalMinutes = activities.reduce((sum, a) => sum + a.timeSpentMinutes, 0);
  return { completedCount, pendingCount, totalMinutes };
}
