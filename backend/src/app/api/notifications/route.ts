import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireAuth } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const [items, user] = await Promise.all([
      prisma.notification.findMany({
        where: {
          userId: ctx.userId,
          OR: [{ organizationId: ctx.organizationId }, { organizationId: null }],
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.user.findUnique({
        where: { id: ctx.userId },
        select: { remindersEnabled: true },
      }),
    ]);
    const unreadCount = items.filter((i) => !i.isRead).length;
    return ok({
      items,
      unreadCount,
      remindersEnabled: user?.remindersEnabled ?? true,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const body = await req.json().catch(() => ({}));
    const id = typeof body?.id === "string" ? body.id : null;

    if (id) {
      await prisma.notification.updateMany({
        where: {
          id,
          userId: ctx.userId,
          OR: [{ organizationId: ctx.organizationId }, { organizationId: null }],
        },
        data: { isRead: true },
      });
    } else {
      await prisma.notification.updateMany({
        where: {
          userId: ctx.userId,
          isRead: false,
          OR: [{ organizationId: ctx.organizationId }, { organizationId: null }],
        },
        data: { isRead: true },
      });
    }

    return ok({ updated: true });
  } catch (err) {
    return handleApiError(err);
  }
}
