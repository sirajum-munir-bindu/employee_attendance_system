import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, created, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { notifyAllEmployeesOnNotice } from "@/lib/push";
import { noticeCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search")?.trim();
    const priority = searchParams.get("priority")?.trim();
    const limitRaw = Number(searchParams.get("limit") ?? "100");
    const limit =
      Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(Math.floor(limitRaw), 200) : 100;

    const where: Prisma.NoticeWhereInput = {
      organizationId: ctx.organizationId,
    };
    if (priority && ["NORMAL", "IMPORTANT", "URGENT"].includes(priority)) {
      where.priority = priority;
    }
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { content: { contains: search, mode: "insensitive" } },
      ];
    }

    const notices = await prisma.notice.findMany({
      where,
      orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
      take: limit,
      include: {
        createdBy: {
          select: {
            id: true,
            email: true,
            employeeProfiles: {
              where: { organizationId: ctx.organizationId },
              select: { fullName: true },
              take: 1,
            },
          },
        },
      },
    });

    return ok(
      notices.map((n) => ({
        id: n.id,
        title: n.title,
        content: n.content,
        priority: n.priority,
        isPinned: n.isPinned,
        createdAt: n.createdAt.toISOString(),
        updatedAt: n.updatedAt.toISOString(),
        authorName: n.createdBy?.employeeProfiles?.[0]?.fullName || n.createdBy?.email || "Admin",
      })),
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = noticeCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const notice = await prisma.notice.create({
      data: {
        organizationId: admin.organizationId,
        title: parsed.data.title,
        content: parsed.data.content,
        priority: parsed.data.priority,
        isPinned: parsed.data.isPinned,
        createdById: admin.userId,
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
      action: "NOTICE_CREATED",
      entityType: "Notice",
      entityId: notice.id,
      afterData: {
        title: notice.title,
        priority: notice.priority,
        isPinned: notice.isPinned,
      },
      req,
    });

    await notifyAllEmployeesOnNotice({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      noticeId: notice.id,
      title: notice.title,
      content: notice.content,
      priority: notice.priority,
    });

    return created({
      id: notice.id,
      title: notice.title,
      content: notice.content,
      priority: notice.priority,
      isPinned: notice.isPinned,
      createdAt: notice.createdAt.toISOString(),
      updatedAt: notice.updatedAt.toISOString(),
      authorName:
        notice.createdBy?.employeeProfiles?.[0]?.fullName || notice.createdBy?.email || "Admin",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
