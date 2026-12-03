import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireAuth } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const items = await prisma.notification.findMany({
      where: { userId: ctx.userId },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    const unreadCount = items.filter((i) => !i.isRead).length;
    return ok({ items, unreadCount });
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
        where: { id, userId: ctx.userId },
        data: { isRead: true },
      });
    } else {
      await prisma.notification.updateMany({
        where: { userId: ctx.userId, isRead: false },
        data: { isRead: true },
      });
    }

    return ok({ updated: true });
  } catch (err) {
    return handleApiError(err);
  }
}
