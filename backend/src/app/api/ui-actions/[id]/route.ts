import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { uiActionButtonUpdateSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireAdmin(req);
    const { id } = await context.params;

    const existing = await prisma.uiActionButton.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) {
      return notFound("UI action button not found");
    }

    const body = await req.json().catch(() => null);
    const parsed = uiActionButtonUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const updated = await prisma.uiActionButton.update({
      where: { id },
      data: {
        ...(parsed.data.label !== undefined ? { label: parsed.data.label } : {}),
        ...(parsed.data.url !== undefined ? { url: parsed.data.url } : {}),
        ...(parsed.data.sortOrder !== undefined ? { sortOrder: parsed.data.sortOrder } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
    });

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "UI_ACTION_BUTTON_UPDATED",
      entityType: "UiActionButton",
      entityId: updated.id,
      beforeData: {
        label: existing.label,
        url: existing.url,
        isActive: existing.isActive,
        sortOrder: existing.sortOrder,
      },
      afterData: {
        label: updated.label,
        url: updated.url,
        isActive: updated.isActive,
        sortOrder: updated.sortOrder,
      },
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireAdmin(req);
    const { id } = await context.params;

    const existing = await prisma.uiActionButton.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) {
      return notFound("UI action button not found");
    }

    await prisma.uiActionButton.delete({ where: { id } });

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "UI_ACTION_BUTTON_DELETED",
      entityType: "UiActionButton",
      entityId: existing.id,
      beforeData: { label: existing.label, url: existing.url },
      req,
    });

    return ok({ deleted: true, id: existing.id });
  } catch (err) {
    return handleApiError(err);
  }
}
