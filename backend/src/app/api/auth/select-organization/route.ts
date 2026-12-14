import { NextResponse } from "next/server";
import { OrganizationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, forbidden, handleApiError, unauthorized } from "@/lib/api-response";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  getAccessTokenTtlSeconds,
  getRefreshTokenTtlDays,
  getUserClaims,
  issueSessionTokens,
  toLegacyUserRole,
  verifyOrgSelectionToken,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getOrganizationSubscriptionSummary } from "@/lib/tenant";
import { selectOrganizationSchema } from "@/lib/validators";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = selectOrganizationSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    let userId: string;
    if (parsed.data.selectionToken) {
      const verified = await verifyOrgSelectionToken(parsed.data.selectionToken);
      userId = verified.sub;
    } else {
      const claims = await getUserClaims(req);
      userId = claims.sub;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          where: { isActive: true },
          include: {
            organization: {
              select: {
                id: true,
                code: true,
                name: true,
                slug: true,
                logoUrl: true,
                status: true,
              },
            },
            employeeProfile: {
              include: {
                department: { select: { id: true, name: true, code: true } },
                designation: { select: { id: true, title: true } },
                defaultShift: true,
              },
            },
          },
        },
        employeeProfiles: {
          where: { deletedAt: null },
          include: {
            department: { select: { id: true, name: true, code: true } },
            designation: { select: { id: true, title: true } },
            defaultShift: true,
          },
        },
      },
    });

    if (!user || !user.isActive) {
      return unauthorized("Account is inactive or does not exist");
    }

    const membership = user.memberships.find(
      (m) => m.organizationId === parsed.data.organizationId,
    );
    if (!membership || !membership.isActive) {
      return forbidden("You do not have active membership in the selected organization");
    }

    if (
      membership.organization.status === OrganizationStatus.SUSPENDED ||
      membership.organization.status === OrganizationStatus.INACTIVE
    ) {
      return forbidden("Selected organization is currently suspended or inactive");
    }

    const employee =
      membership.employeeProfile ??
      user.employeeProfiles.find((ep) => ep.organizationId === membership.organizationId) ??
      null;

    if (employee && (employee.deletedAt || !employee.isActive)) {
      return unauthorized("Your employee profile in this organization has been deactivated");
    }

    const tokens = await issueSessionTokens(
      {
        userId: user.id,
        email: user.email,
        platformRole: user.platformRole,
        organizationId: membership.organizationId,
        membershipId: membership.id,
        orgRole: membership.role,
        employeeId: employee?.id ?? null,
      },
      parsed.data.deviceInfo,
    );

    const [subscription] = await Promise.all([
      getOrganizationSubscriptionSummary(membership.organizationId),
      prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
    ]);

    await writeAuditLog({
      organizationId: membership.organizationId,
      actorUserId: user.id,
      action: "ORGANIZATION_SELECTED",
      entityType: "Organization",
      entityId: membership.organizationId,
      afterData: { organizationCode: membership.organization.code, orgRole: membership.role },
      req,
    });

    const membershipsSummary = user.memberships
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
      }));

    const response = NextResponse.json({
      success: true,
      data: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        organization: membership.organization,
        subscription,
        memberships: membershipsSummary,
        user: {
          id: user.id,
          email: user.email,
          platformRole: user.platformRole,
          role: toLegacyUserRole(membership.role),
          orgRole: membership.role,
          organizationId: membership.organizationId,
          employee: employee
            ? {
                id: employee.id,
                employeeCode: employee.employeeCode,
                fullName: employee.fullName,
                phone: employee.phone,
                avatarUrl: employee.avatarUrl,
                department: employee.department,
                designation: employee.designation,
                defaultShift: employee.defaultShift,
                employmentStatus: employee.employmentStatus,
              }
            : null,
        },
      },
    });

    const isProd = process.env.NODE_ENV === "production";
    response.cookies.set(ACCESS_COOKIE_NAME, tokens.accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: getAccessTokenTtlSeconds(),
    });
    response.cookies.set(REFRESH_COOKIE_NAME, tokens.refreshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: getRefreshTokenTtlDays() * 24 * 60 * 60,
    });

    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
