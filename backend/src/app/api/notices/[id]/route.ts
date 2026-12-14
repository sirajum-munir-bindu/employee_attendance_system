import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { noticeUpdateSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = noticeUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.notice.findFirst({
      where: { id, organizationId: admin.organizationId },
    });
    if (!existing) return notFound("Notice not found");

    const updated = await prisma.notice.update({
      where: { id },
      data: {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
        ...(parsed.data.priority !== undefined ? { priority: parsed.data.priority } : {}),
        ...(parsed.data.isPinned !== undefined ? { isPinned: parsed.data.isPinned } : {}),
      },
      include: {
        createdBy: {
          select: {
            id: true,
            email: true,
            employeeProfiles: {
              where: { organizationId: admin.organizationId },
              select: { fullName: true },
              take: 1,
            },
          },
        },
      },
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "NOTICE_UPDATED",
      entityType: "Notice",
      entityId: id,
      beforeData: {
        title: existing.title,
        priority: existing.priority,
        isPinned: existing.isPinned,
      },
      afterData: parsed.data,
      req,
    });

    return ok({
      id: updated.id,
      title: updated.title,
      content: updated.content,
      priority: updated.priority,
      isPinned: updated.isPinned,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
      authorName:
        updated.createdBy?.employeeProfiles?.[0]?.fullName || updated.createdBy?.email || "Admin",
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
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const existing = await prisma.notice.findFirst({
      where: { id, organizationId: admin.organizationId },
    });
    if (!existing) return notFound("Notice not found");

    await prisma.notice.delete({ where: { id } });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "NOTICE_DELETED",
      entityType: "Notice",
      entityId: id,
      beforeData: {
        title: existing.title,
        priority: existing.priority,
      },
      req,
    });

    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
