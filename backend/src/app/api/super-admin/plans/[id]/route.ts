import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireSuperAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { subscriptionPlanUpdateSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = subscriptionPlanUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!existing) return notFound("Subscription plan not found");

    const updated = await prisma.subscriptionPlan.update({
      where: { id },
      data: parsed.data,
    });

    await writeAuditLog({
      organizationId: null,
      actorUserId: superAdmin.userId,
      action: "SUBSCRIPTION_PLAN_UPDATED",
      entityType: "SubscriptionPlan",
      entityId: id,
      beforeData: existing,
      afterData: updated,
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
