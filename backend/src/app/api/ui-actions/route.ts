import { prisma } from "@/lib/prisma";
import { badRequest, created, handleApiError, ok } from "@/lib/api-response";
import { isAdminRole, requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { uiActionButtonCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const includeInactive =
      searchParams.get("includeInactive") === "true" && isAdminRole(ctx.orgRole);

    const buttons = await prisma.uiActionButton.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        label: true,
        url: true,
        sortOrder: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return ok(buttons);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = uiActionButtonCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const button = await prisma.uiActionButton.create({
      data: {
        organizationId: ctx.organizationId,
        label: parsed.data.label,
        url: parsed.data.url,
        sortOrder: parsed.data.sortOrder,
        isActive: parsed.data.isActive,
        createdById: ctx.userId,
      },
    });

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "UI_ACTION_BUTTON_CREATED",
      entityType: "UiActionButton",
      entityId: button.id,
      afterData: { label: button.label, url: button.url, isActive: button.isActive },
      req,
    });

    return created(button);
  } catch (err) {
    return handleApiError(err);
  }
}
