import { OrganizationStatus, PlatformRole, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { HttpError, handleApiError, ok } from "@/lib/api-response";
import { getUserClaims, requireAuth, toLegacyUserRole } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";
import { getOrganizationSubscriptionSummary } from "@/lib/tenant";

export async function GET(req: Request) {
  try {
    const claims = await getUserClaims(req);

    // Super Admin with platform-only session (no organizationId in JWT)
    if (claims.platformRole === PlatformRole.SUPER_ADMIN && !claims.organizationId) {
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: claims.sub },
        select: {
          id: true,
          email: true,
          platformRole: true,
          isActive: true,
          lastLoginAt: true,
          memberships: {
            where: { isActive: true },
            include: {
              organization: {
                select: { id: true, code: true, name: true, slug: true, logoUrl: true, status: true },
              },
            },
          },
        },
      });
      if (!user.isActive || user.platformRole !== PlatformRole.SUPER_ADMIN) {
        throw new HttpError(401, "ACCOUNT_DISABLED", "Account is inactive");
      }

      return ok({
        user: {
          id: user.id,
          email: user.email,
          platformRole: user.platformRole,
          role: UserRole.ADMIN,
          orgRole: null,
          organizationId: null,
          lastLoginAt: user.lastLoginAt,
          employee: null,
        },
        organization: null,
        subscription: null,
        memberships: user.memberships
          .filter(
            (m) =>
              m.organization.status !== OrganizationStatus.SUSPENDED &&
              m.organization.status !== OrganizationStatus.INACTIVE,
          )
          .map((m) => ({
            organizationId: m.organization.id,
            code: m.organization.code,
            name: m.organization.name,
            logoUrl: m.organization.logoUrl,
            status: m.organization.status,
            orgRole: m.role,
            role: toLegacyUserRole(m.role),
          })),
        policy: null,
      });
    }

    const ctx = await requireAuth(req);
    const [user, employee, policy, subscription, memberships] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: ctx.userId },
        select: { id: true, email: true, platformRole: true, lastLoginAt: true },
      }),
      ctx.employeeId
        ? prisma.employeeProfile.findFirst({
            where: { id: ctx.employeeId, organizationId: ctx.organizationId },
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              phone: true,
              avatarUrl: true,
              joinDate: true,
              employmentStatus: true,
              department: { select: { id: true, name: true, code: true } },
              designation: { select: { id: true, title: true } },
              defaultShift: true,
            },
          })
        : Promise.resolve(null),
      getActivePolicy(ctx.organizationId),
      getOrganizationSubscriptionSummary(ctx.organizationId),
      prisma.organizationMembership.findMany({
        where: {
          userId: ctx.userId,
          isActive: true,
          organization: {
            status: { notIn: [OrganizationStatus.SUSPENDED, OrganizationStatus.INACTIVE] },
          },
        },
        include: {
          organization: {
            select: { id: true, code: true, name: true, logoUrl: true, status: true },
          },
        },
        orderBy: [{ isDefault: "desc" }, { joinedAt: "asc" }],
      }),
    ]);

    return ok({
      user: {
        id: user.id,
        email: user.email,
        platformRole: user.platformRole,
        role: ctx.role,
        orgRole: ctx.orgRole,
        organizationId: ctx.organizationId,
        lastLoginAt: user.lastLoginAt,
        employee,
      },
      organization: ctx.organization,
      subscription,
      memberships: memberships.map((m) => ({
        organizationId: m.organization.id,
        code: m.organization.code,
        name: m.organization.name,
        logoUrl: m.organization.logoUrl,
        status: m.organization.status,
        orgRole: m.role,
        role: toLegacyUserRole(m.role),
      })),
      policy: {
        timezone: policy.timezone,
        officeStartTime: policy.officeStartTime,
        officeEndTime: policy.officeEndTime,
        gracePeriodMinutes: policy.gracePeriodMinutes,
        lateThresholdMinutes: policy.lateThresholdMinutes,
        minimumWorkingMinutes: policy.minimumWorkingMinutes,
        workReportDeadlineTime: policy.workReportDeadlineTime,
        weekendDays: policy.weekendDays,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
