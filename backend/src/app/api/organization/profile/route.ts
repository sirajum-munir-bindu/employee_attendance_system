import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getOrganizationSubscriptionSummary } from "@/lib/tenant";
import { organizationProfileUpdateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const [organization, subscription] = await Promise.all([
      prisma.organization.findUniqueOrThrow({
        where: { id: ctx.organizationId },
      }),
      getOrganizationSubscriptionSummary(ctx.organizationId),
    ]);

    return ok({ organization, subscription });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = organizationProfileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.organization.findUniqueOrThrow({
      where: { id: admin.organizationId },
    });

    const updated = await prisma.organization.update({
      where: { id: admin.organizationId },
      data: {
        name: parsed.data.name,
        logoUrl: parsed.data.logoUrl === "" ? null : parsed.data.logoUrl,
        email: parsed.data.email === "" ? null : parsed.data.email,
        phone: parsed.data.phone,
        address: parsed.data.address,
        industry: parsed.data.industry,
      },
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "ORGANIZATION_PROFILE_UPDATED",
      entityType: "Organization",
      entityId: admin.organizationId,
      beforeData: existing,
      afterData: updated,
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
