import { prisma } from "@/lib/prisma";
import { badRequest, forbidden, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { formatDateOnly } from "@/lib/timezone";
import { workActivityUpdateSchema } from "@/lib/validators";
import { canEmployeeEditReport, recalculateWorkReport } from "@/lib/work-report";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = workActivityUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.workActivity.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { workReport: true },
    });
    if (!existing) return notFound("Work activity not found");
    if (existing.employeeId !== ctx.employeeId) {
      return forbidden("You can only modify your own work activities");
    }

    const editCheck = canEmployeeEditReport(existing.workReport);
    if (!editCheck.allowed) {
      return forbidden(editCheck.reason || "Work report is locked for editing");
    }

    const updated = await prisma.workActivity.update({
      where: { id },
      data: {
        title: parsed.data.title,
        description: parsed.data.description,
        departmentOrProject: parsed.data.departmentOrProject,
        taskCategory: parsed.data.taskCategory,
        status: parsed.data.status,
        priority: parsed.data.priority,
        timeSpentMinutes: parsed.data.timeSpentMinutes,
        completionPercentage: parsed.data.completionPercentage,
        attachmentName: parsed.data.attachmentName,
        attachmentUrl: parsed.data.attachmentUrl,
      },
    });

    const report = await recalculateWorkReport(existing.workReportId);

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "WORK_ACTIVITY_UPDATED",
      entityType: "WorkActivity",
      entityId: id,
      afterData: parsed.data,
      req,
    });

    return ok({
      activity: { ...updated, activityDate: formatDateOnly(updated.activityDate) },
      report: { ...report, reportDate: formatDateOnly(report.reportDate) },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const { id } = await context.params;

    const existing = await prisma.workActivity.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { workReport: true },
    });
    if (!existing) return notFound("Work activity not found");
    if (existing.employeeId !== ctx.employeeId) {
      return forbidden("You can only delete your own work activities");
    }

    const editCheck = canEmployeeEditReport(existing.workReport);
    if (!editCheck.allowed) {
      return forbidden(editCheck.reason || "Work report is locked for editing");
    }

    await prisma.workActivity.delete({ where: { id } });
    const report = await recalculateWorkReport(existing.workReportId);

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "WORK_ACTIVITY_DELETED",
      entityType: "WorkActivity",
      entityId: id,
      req,
    });

    return ok({
      deleted: true,
      report: { ...report, reportDate: formatDateOnly(report.reportDate) },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
