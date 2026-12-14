import { WorkReportStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, forbidden, handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, getLocalDateString, parseDateOnly } from "@/lib/timezone";
import { workReportSubmitSchema } from "@/lib/validators";
import {
  canEmployeeEditReport,
  getOrCreateWorkReport,
  recalculateWorkReport,
} from "@/lib/work-report";

export async function POST(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const body = await req.json().catch(() => ({}));
    const parsed = workReportSubmitSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const policy = await getActivePolicy(ctx.organizationId);
    const dateIso = parsed.data.reportDate || getLocalDateString(new Date(), policy.timezone);
    const reportDate = parseDateOnly(dateIso);

    const report = await getOrCreateWorkReport(
      ctx.organizationId,
      ctx.employeeId,
      dateIso,
      reportDate,
    );
    const editCheck = canEmployeeEditReport(report);
    if (!editCheck.allowed) {
      return forbidden(editCheck.reason || "Submission deadline has passed");
    }

    const activityCount = await prisma.workActivity.count({
      where: { workReportId: report.id },
    });
    if (activityCount === 0) {
      return badRequest("Add at least one work activity before submitting your daily report");
    }

    await prisma.workReport.update({
      where: { id: report.id },
      data: {
        summary: parsed.data.summary ?? report.summary,
        status: WorkReportStatus.SUBMITTED,
        submittedAt: new Date(),
        isUnlockedByAdmin: false,
      },
    });

    const updated = await recalculateWorkReport(report.id);

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "WORK_REPORT_SUBMITTED",
      entityType: "WorkReport",
      entityId: report.id,
      afterData: { reportDate: dateIso, totalMinutesSpent: updated.totalMinutesSpent },
      req,
    });

    return ok({
      ...updated,
      reportDate: formatDateOnly(updated.reportDate),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
