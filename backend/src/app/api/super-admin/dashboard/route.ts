import { OrganizationStatus, SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireSuperAdmin } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    await requireSuperAdmin(req);

    const [
      organizations,
      totalEmployees,
      activeSubscriptionsCount,
      platformSettings,
      recentAuditLogs,
    ] = await Promise.all([
      prisma.organization.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          subscriptions: {
            where: { isCurrent: true },
            take: 1,
            include: { plan: true },
          },
          _count: {
            select: {
              employees: { where: { deletedAt: null } },
              memberships: { where: { isActive: true } },
            },
          },
        },
      }),
      prisma.employeeProfile.count({ where: { deletedAt: null } }),
      prisma.organizationSubscription.count({
        where: {
          isCurrent: true,
          status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL] },
        },
      }),
      prisma.platformSetting.findUnique({ where: { id: "platform" } }),
      prisma.auditLog.findMany({
        where: { organizationId: null },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { actor: { select: { email: true } } },
      }),
    ]);

    const warningDays = platformSettings?.expiryWarningDays ?? 7;
    const todayMs = new Date().setUTCHours(0, 0, 0, 0);
    const warningMs = todayMs + warningDays * 24 * 60 * 60 * 1000;

    let activeOrgs = 0;
    let suspendedOrgs = 0;
    let expiredOrgs = 0;
    let inactiveOrgs = 0;
    let expiringSubscriptions = 0;

    const growthMap = new Map<string, number>();

    for (const org of organizations) {
      if (org.status === OrganizationStatus.ACTIVE) activeOrgs++;
      else if (org.status === OrganizationStatus.SUSPENDED) suspendedOrgs++;
      else if (org.status === OrganizationStatus.EXPIRED) expiredOrgs++;
      else if (org.status === OrganizationStatus.INACTIVE) inactiveOrgs++;

      const sub = org.subscriptions[0];
      if (sub?.expiryDate) {
        const expMs = new Date(sub.expiryDate).setUTCHours(0, 0, 0, 0);
        if (expMs >= todayMs && expMs <= warningMs) {
          expiringSubscriptions++;
        }
      }

      const monthKey = org.createdAt.toISOString().slice(0, 7);
      growthMap.set(monthKey, (growthMap.get(monthKey) ?? 0) + 1);
    }

    // Build continuous 6-month series ending at the latest relevant month
    const nowRef = new Date();
    let endYear = nowRef.getUTCFullYear();
    let endMonthIndex = nowRef.getUTCMonth(); // 0..11
    for (const key of growthMap.keys()) {
      const [yStr, mStr] = key.split("-");
      const y = Number(yStr);
      const mIdx = Number(mStr) - 1;
      if (y > endYear || (y === endYear && mIdx > endMonthIndex)) {
        endYear = y;
        endMonthIndex = mIdx;
      }
    }

    const organizationGrowth: Array<{ month: string; count: number }> = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(Date.UTC(endYear, endMonthIndex - offset, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      organizationGrowth.push({
        month: key,
        count: growthMap.get(key) ?? 0,
      });
    }

    const employeeDistribution = [...organizations]
      .sort((a, b) => b._count.employees - a._count.employees)
      .slice(0, 10)
      .map((org) => {
        const sub = org.subscriptions[0];
        const maxLimit = sub ? (sub.customEmployeeLimit ?? sub.plan.maxEmployees) : 20;
        return {
          id: org.id,
          code: org.code,
          name: org.name,
          status: org.status,
          employeeCount: org._count.employees,
          employeeLimit: maxLimit,
          planName: sub?.plan.name ?? "Unassigned",
          expiryDate: sub?.expiryDate ? sub.expiryDate.toISOString().slice(0, 10) : null,
        };
      });

    return ok({
      kpis: {
        totalOrganizations: organizations.length,
        activeOrganizations: activeOrgs,
        suspendedOrganizations: suspendedOrgs,
        expiredOrganizations: expiredOrgs,
        inactiveOrganizations: inactiveOrgs,
        totalEmployees,
        activeSubscriptions: activeSubscriptionsCount,
        expiringSubscriptions,
      },
      organizationGrowth,
      employeeDistribution,
      recentAuditLogs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
