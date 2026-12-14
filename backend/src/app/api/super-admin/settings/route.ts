import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, ok } from "@/lib/api-response";
import { requireSuperAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { platformSettingsUpdateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    await requireSuperAdmin(req);
    let settings = await prisma.platformSetting.findUnique({
      where: { id: "platform" },
    });
    if (!settings) {
      settings = await prisma.platformSetting.create({
        data: { id: "platform" },
      });
    }

    const auditLogs = await prisma.auditLog.findMany({
      where: { organizationId: null },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: { actor: { select: { email: true } } },
    });

    return ok({ settings, auditLogs });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = platformSettingsUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const updated = await prisma.platformSetting.upsert({
      where: { id: "platform" },
      update: {
        ...parsed.data,
        supportEmail: parsed.data.supportEmail === "" ? null : parsed.data.supportEmail,
        updatedById: superAdmin.userId,
      },
      create: {
        id: "platform",
        ...parsed.data,
        supportEmail: parsed.data.supportEmail === "" ? null : parsed.data.supportEmail,
        updatedById: superAdmin.userId,
      },
    });

    await writeAuditLog({
      organizationId: null,
      actorUserId: superAdmin.userId,
      action: "PLATFORM_SETTINGS_UPDATED",
      entityType: "PlatformSetting",
      entityId: "platform",
      afterData: updated,
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
