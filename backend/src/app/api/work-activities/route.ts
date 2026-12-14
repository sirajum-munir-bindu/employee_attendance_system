import { prisma } from "@/lib/prisma";
import { badRequest, created, forbidden, handleApiError } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, getLocalDateString, parseDateOnly } from "@/lib/timezone";
import { workActivityCreateSchema } from "@/lib/validators";
import {
  canEmployeeEditReport,
  getOrCreateWorkReport,
  recalculateWorkReport,
} from "@/lib/work-report";

export async function POST(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = workActivityCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const policy = await getActivePolicy(ctx.organizationId);
    const todayIso = getLocalDateString(new Date(), policy.timezone);
    const dateIso = parsed.data.activityDate || todayIso;
    const activityDate = parseDateOnly(dateIso);

    const report = await getOrCreateWorkReport(
      ctx.organizationId,
      ctx.employeeId,
      dateIso,
      activityDate,
    );
    const editCheck = canEmployeeEditReport(report);
    if (!editCheck.allowed) {
      return forbidden(editCheck.reason || "Work report is locked for editing");
    }

    const activity = await prisma.workActivity.create({
      data: {
        organizationId: ctx.organizationId,
        workReportId: report.id,
        employeeId: ctx.employeeId,
        activityDate,
        title: parsed.data.title,
        description: parsed.data.description,
        departmentOrProject: parsed.data.departmentOrProject || "General",
        taskCategory: parsed.data.taskCategory || "General",
        status: parsed.data.status,
        priority: parsed.data.priority ?? "MEDIUM",
        timeSpentMinutes: parsed.data.timeSpentMinutes,
        completionPercentage: parsed.data.completionPercentage,
        attachmentName: parsed.data.attachmentName ?? null,
        attachmentUrl: parsed.data.attachmentUrl ?? null,
      },
    });

    const updatedReport = await recalculateWorkReport(report.id);

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "WORK_ACTIVITY_CREATED",
      entityType: "WorkActivity",
      entityId: activity.id,
      afterData: { title: activity.title, date: dateIso },
      req,
    });

    return created({
      activity: {
        ...activity,
        activityDate: formatDateOnly(activity.activityDate),
      },
      report: {
        ...updatedReport,
        reportDate: formatDateOnly(updatedReport.reportDate),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
