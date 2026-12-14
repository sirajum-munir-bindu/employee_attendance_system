import { prisma } from "@/lib/prisma";
import { badRequest, conflict, created, handleApiError, ok } from "@/lib/api-response";
import { requireSuperAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { ensureDefaultSubscriptionPlans } from "@/lib/tenant";
import { subscriptionPlanCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    await requireSuperAdmin(req);
    await ensureDefaultSubscriptionPlans();
    const plans = await prisma.subscriptionPlan.findMany({
      orderBy: [{ sortOrder: "asc" }, { maxEmployees: "asc" }],
      include: {
        _count: {
          select: {
            subscriptions: { where: { isCurrent: true } },
          },
        },
      },
    });
    return ok(plans);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = subscriptionPlanCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const exists = await prisma.subscriptionPlan.findUnique({
      where: { code: parsed.data.code },
    });
    if (exists) {
      return conflict(`Plan code "${parsed.data.code}" already exists`);
    }

    const plan = await prisma.subscriptionPlan.create({
      data: parsed.data,
    });

    await writeAuditLog({
      organizationId: null,
      actorUserId: superAdmin.userId,
      action: "SUBSCRIPTION_PLAN_CREATED",
      entityType: "SubscriptionPlan",
      entityId: plan.id,
      afterData: plan,
      req,
    });

    return created(plan);
  } catch (err) {
    return handleApiError(err);
  }
}
