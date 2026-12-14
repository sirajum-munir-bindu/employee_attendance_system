import { WorkReportStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { createNotification, writeAuditLog } from "@/lib/audit";
import { formatDateOnly } from "@/lib/timezone";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;

    const existing = await prisma.workReport.findFirst({
      where: { id, organizationId: admin.organizationId },
      include: { employee: { include: { user: { select: { id: true } } } } },
    });
    if (!existing) return notFound("Work report not found");

    const updated = await prisma.workReport.update({
      where: { id },
      data: {
        isUnlockedByAdmin: true,
        status: WorkReportStatus.UNLOCKED,
        unlockedById: admin.userId,
        unlockedAt: new Date(),
      },
    });

    await Promise.all([
      writeAuditLog({
        organizationId: admin.organizationId,
        actorUserId: admin.userId,
        action: "WORK_REPORT_UNLOCKED",
        entityType: "WorkReport",
        entityId: id,
        req,
      }),
      createNotification({
        organizationId: admin.organizationId,
        userId: existing.employee.user.id,
        title: "Work Report Unlocked",
        body: `Your work report for ${formatDateOnly(existing.reportDate)} has been unlocked for editing by an administrator.`,
        type: "WORK_REPORT",
      }),
    ]);

    return ok({ ...updated, reportDate: formatDateOnly(updated.reportDate) });
  } catch (err) {
    return handleApiError(err);
  }
}
