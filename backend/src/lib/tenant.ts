import { OrganizationStatus, Prisma, SubscriptionStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { HttpError } from "./api-response";
import { DEFAULT_TIMEZONE } from "./timezone";

export interface OrganizationSubscriptionSummary {
  subscriptionId: string | null;
  planId: string | null;
  planCode: string | null;
  planName: string;
  status: SubscriptionStatus | "NONE";
  startDate: string | null;
  expiryDate: string | null;
  maxEmployees: number;
  usedEmployees: number;
  remainingSlots: number;
  isUnlimited: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysUntilExpiry: number | null;
  canAddEmployees: boolean;
}

/**
 * Resolves the active subscription and live employee quota usage for one organization.
 */
export async function getOrganizationSubscriptionSummary(
  organizationId: string,
): Promise<OrganizationSubscriptionSummary> {
  const [subscription, usedEmployees, platformSettings] = await Promise.all([
    prisma.organizationSubscription.findFirst({
      where: { organizationId, isCurrent: true },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    }),
    prisma.employeeProfile.count({
      where: { organizationId, deletedAt: null },
    }),
    prisma.platformSetting.findUnique({ where: { id: "platform" } }),
  ]);

  const warningDays = platformSettings?.expiryWarningDays ?? 7;

  if (!subscription) {
    const defaultMax = platformSettings?.defaultMaxEmployees ?? 20;
    return {
      subscriptionId: null,
      planId: null,
      planCode: null,
      planName: "Unassigned",
      status: "NONE",
      startDate: null,
      expiryDate: null,
      maxEmployees: defaultMax,
      usedEmployees,
      remainingSlots: Math.max(0, defaultMax - usedEmployees),
      isUnlimited: false,
      isExpired: false,
      isExpiringSoon: false,
      daysUntilExpiry: null,
      canAddEmployees: usedEmployees < defaultMax,
    };
  }

  const isUnlimited = subscription.plan.isCustomLimit && subscription.customEmployeeLimit == null;
  const maxEmployees = subscription.customEmployeeLimit ?? subscription.plan.maxEmployees;

  const todayMs = new Date().setUTCHours(0, 0, 0, 0);
  const expiryMs = subscription.expiryDate
    ? new Date(subscription.expiryDate).setUTCHours(0, 0, 0, 0)
    : null;
  const daysUntilExpiry =
    expiryMs !== null ? Math.ceil((expiryMs - todayMs) / (24 * 60 * 60 * 1000)) : null;

  const isExpired =
    subscription.status === SubscriptionStatus.EXPIRED ||
    (daysUntilExpiry !== null && daysUntilExpiry < 0);
  const isExpiringSoon =
    !isExpired && daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry <= warningDays;

  const isBlockedStatus =
    subscription.status === SubscriptionStatus.SUSPENDED ||
    subscription.status === SubscriptionStatus.CANCELLED ||
    isExpired;

  return {
    subscriptionId: subscription.id,
    planId: subscription.planId,
    planCode: subscription.plan.code,
    planName: subscription.plan.name,
    status: isExpired ? SubscriptionStatus.EXPIRED : subscription.status,
    startDate: subscription.startDate.toISOString().slice(0, 10),
    expiryDate: subscription.expiryDate ? subscription.expiryDate.toISOString().slice(0, 10) : null,
    maxEmployees,
    usedEmployees,
    remainingSlots: isUnlimited ? 999999 : Math.max(0, maxEmployees - usedEmployees),
    isUnlimited,
    isExpired,
    isExpiringSoon,
    daysUntilExpiry,
    canAddEmployees: !isBlockedStatus && (isUnlimited || usedEmployees < maxEmployees),
  };
}

/**
 * Enforces subscription status and employee limits before adding a new employee to an organization.
 */
export async function assertCanAddEmployee(organizationId: string): Promise<void> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { status: true, name: true },
  });
  if (!org) {
    throw new HttpError(404, "NOT_FOUND", "Organization not found");
  }
  if (org.status !== OrganizationStatus.ACTIVE) {
    throw new HttpError(
      403,
      "ORGANIZATION_NOT_ACTIVE",
      `Cannot add employees while organization status is ${org.status}.`,
    );
  }

  const summary = await getOrganizationSubscriptionSummary(organizationId);
  if (summary.isExpired || summary.status === SubscriptionStatus.CANCELLED || summary.status === SubscriptionStatus.SUSPENDED) {
    throw new HttpError(
      403,
      "SUBSCRIPTION_INACTIVE",
      "Your organization subscription is expired or inactive. Contact your platform administrator to renew before adding employees.",
    );
  }
  if (!summary.isUnlimited && summary.usedEmployees >= summary.maxEmployees) {
    throw new HttpError(
      403,
      "EMPLOYEE_LIMIT_REACHED",
      `Employee limit reached (${summary.usedEmployees}/${summary.maxEmployees} on ${summary.planName} plan). Upgrade your subscription plan to add more employees.`,
    );
  }
}

/**
 * Verifies that every provided relational ID belongs strictly to the caller's organizationId
 * to prevent cross-tenant foreign-key injection / IDOR.
 */
export async function assertTenantEntitiesBelongToOrg(
  organizationId: string,
  refs: {
    departmentId?: string | null;
    designationId?: string | null;
    shiftId?: string | null;
    employeeId?: string | null;
    employeeIds?: string[];
  },
): Promise<void> {
  const checks: Array<Promise<void>> = [];

  if (refs.departmentId) {
    checks.push(
      prisma.department
        .findFirst({ where: { id: refs.departmentId, organizationId }, select: { id: true } })
        .then((row) => {
          if (!row) throw new HttpError(400, "INVALID_DEPARTMENT", "Department not found in your organization");
        }),
    );
  }

  if (refs.designationId) {
    checks.push(
      prisma.designation
        .findFirst({ where: { id: refs.designationId, organizationId }, select: { id: true } })
        .then((row) => {
          if (!row) throw new HttpError(400, "INVALID_DESIGNATION", "Designation not found in your organization");
        }),
    );
  }

  if (refs.shiftId) {
    checks.push(
      prisma.shift
        .findFirst({ where: { id: refs.shiftId, organizationId }, select: { id: true } })
        .then((row) => {
          if (!row) throw new HttpError(400, "INVALID_SHIFT", "Shift not found in your organization");
        }),
    );
  }

  if (refs.employeeId) {
    checks.push(
      prisma.employeeProfile
        .findFirst({
          where: { id: refs.employeeId, organizationId, deletedAt: null },
          select: { id: true },
        })
        .then((row) => {
          if (!row) throw new HttpError(404, "NOT_FOUND", "Employee not found in your organization");
        }),
    );
  }

  if (refs.employeeIds && refs.employeeIds.length > 0) {
    const uniqueIds = Array.from(new Set(refs.employeeIds));
    checks.push(
      prisma.employeeProfile
        .count({
          where: { id: { in: uniqueIds }, organizationId, deletedAt: null },
        })
        .then((count) => {
          if (count !== uniqueIds.length) {
            throw new HttpError(
              400,
              "INVALID_EMPLOYEE",
              "One or more selected employees do not belong to your organization",
            );
          }
        }),
    );
  }

  await Promise.all(checks);
}

/**
 * Generates the next sequential ORG-XXXX organization code inside a transaction.
 */
export async function generateNextOrganizationCode(
  tx: Prisma.TransactionClient,
): Promise<string> {
  const existing = await tx.organization.findMany({
    select: { code: true },
  });

  let maxNum = 0;
  for (const row of existing) {
    const match = /^ORG-(\d+)$/i.exec(row.code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const next = String(maxNum + 1).padStart(4, "0");
  return `ORG-${next}`;
}

export function slugifyOrganizationName(name: string, code: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = code.toLowerCase();
  return base ? `${base}-${suffix}` : suffix;
}

/**
 * Ensures the 4 baseline SaaS subscription plans exist when starting from an empty table.
 */
export async function ensureDefaultSubscriptionPlans(): Promise<void> {
  const count = await prisma.subscriptionPlan.count();
  if (count > 0) return;

  const defaults = [
    {
      code: "STARTER",
      name: "Starter",
      description: "Up to 20 employees for small teams",
      maxEmployees: 20,
      isCustomLimit: false,
      sortOrder: 1,
    },
    {
      code: "BUSINESS",
      name: "Business",
      description: "Up to 50 employees for growing organizations",
      maxEmployees: 50,
      isCustomLimit: false,
      sortOrder: 2,
    },
    {
      code: "PROFESSIONAL",
      name: "Professional",
      description: "Up to 100 employees with multi-department analytics",
      maxEmployees: 100,
      isCustomLimit: false,
      sortOrder: 3,
    },
    {
      code: "ENTERPRISE",
      name: "Enterprise",
      description: "Custom employee limits for large enterprises",
      maxEmployees: 5000,
      isCustomLimit: true,
      sortOrder: 4,
    },
  ];

  await prisma.subscriptionPlan.createMany({
    data: defaults,
    skipDuplicates: true,
  });
}

/**
 * Seeds default policy, departments, designations, and standard shift for a newly created organization.
 */
export async function provisionDefaultOrgEntities(
  tx: Prisma.TransactionClient,
  organizationId: string,
  organizationName: string,
) {
  const [
    policy,
    department,
    hrDepartment,
    adminDesignation,
    employeeDesignation,
    defaultShift,
  ] = await Promise.all([
    tx.attendancePolicy.create({
      data: {
        organizationId,
        name: `${organizationName} Standard Policy`,
        timezone: DEFAULT_TIMEZONE,
        officeStartTime: "09:00",
        officeEndTime: "18:00",
        gracePeriodMinutes: 15,
        lateThresholdMinutes: 15,
        minimumWorkingMinutes: 480,
        workReportDeadlineTime: "23:59",
        allowCheckInBeforeMinutes: 120,
        correctionMaxDaysBack: 14,
        requireCorrectionNote: true,
        weekendDays: [5, 6],
        annualLeaveQuota: 14,
        casualLeaveQuota: 10,
        sickLeaveQuota: 10,
        isActive: true,
      },
    }),
    tx.department.create({
      data: {
        organizationId,
        name: "General Operations",
        code: "GEN",
        description: "Default organization department",
        isActive: true,
      },
    }),
    tx.department.create({
      data: {
        organizationId,
        name: "Administration & HR",
        code: "HR",
        description: "Organization leadership and HR",
        isActive: true,
      },
    }),
    tx.designation.create({
      data: {
        organizationId,
        title: "Organization Administrator",
        level: 5,
        isActive: true,
      },
    }),
    tx.designation.create({
      data: {
        organizationId,
        title: "Team Member",
        level: 1,
        isActive: true,
      },
    }),
    tx.shift.create({
      data: {
        organizationId,
        name: "Standard Office Shift",
        code: "DAY",
        startTime: "09:00",
        endTime: "18:00",
        graceMinutes: 15,
        lateThresholdMinutes: 15,
        minimumWorkMinutes: 480,
        isDefault: true,
        isActive: true,
      },
    }),
  ]);

  return {
    policy,
    department,
    hrDepartment,
    adminDesignation,
    employeeDesignation,
    defaultShift,
  };
}
