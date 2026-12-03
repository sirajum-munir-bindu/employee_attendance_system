import { prisma } from "@/lib/prisma";
import { handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const existing = await prisma.holiday.findUnique({ where: { id } });
    if (!existing) return notFound("Holiday not found");

    await prisma.holiday.delete({ where: { id } });
    await writeAuditLog({
      actorUserId: admin.userId,
      action: "HOLIDAY_DELETED",
      entityType: "Holiday",
      entityId: id,
      req,
    });

    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
