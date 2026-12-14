import { prisma } from "@/lib/prisma";
import { handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { formatDateOnly } from "@/lib/timezone";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;

    const existing = await prisma.workReport.findFirst({
      where: { id, organizationId: admin.organizationId },
      include: {
        employee: { select: { employeeCode: true, fullName: true } },
        _count: { select: { activities: true } },
      },
    });
    if (!existing) return notFound("Work report not found");

    await prisma.workReport.delete({ where: { id } });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "WORK_REPORT_DELETED",
      entityType: "WorkReport",
      entityId: id,
      beforeData: {
        employeeId: existing.employeeId,
        employeeCode: existing.employee.employeeCode,
        fullName: existing.employee.fullName,
        reportDate: formatDateOnly(existing.reportDate),
        status: existing.status,
        activitiesCount: existing._count.activities,
        totalMinutesSpent: existing.totalMinutesSpent,
      },
      req,
    });

    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
