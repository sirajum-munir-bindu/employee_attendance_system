import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireAuth } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";
import { getOrganizationSubscriptionSummary } from "@/lib/tenant";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const [departments, designations, shifts, policy, subscription] = await Promise.all([
      prisma.department.findMany({
        where: { organizationId: ctx.organizationId, isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.designation.findMany({
        where: { organizationId: ctx.organizationId, isActive: true },
        orderBy: [{ level: "desc" }, { title: "asc" }],
      }),
      prisma.shift.findMany({
        where: { organizationId: ctx.organizationId, isActive: true },
        orderBy: { startTime: "asc" },
      }),
      getActivePolicy(ctx.organizationId),
      getOrganizationSubscriptionSummary(ctx.organizationId),
    ]);
    return ok({
      organization: ctx.organization,
      subscription,
      departments,
      designations,
      shifts,
      policy,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
