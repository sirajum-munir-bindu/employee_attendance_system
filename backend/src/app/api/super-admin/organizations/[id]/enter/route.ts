import { NextResponse } from "next/server";
import { OrganizationRole, OrganizationStatus, PlatformRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { forbidden, handleApiError, notFound } from "@/lib/api-response";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  getAccessTokenTtlSeconds,
  getRefreshTokenTtlDays,
  issueSessionTokens,
  requireSuperAdmin,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const { id } = await context.params;

    const org = await prisma.organization.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        name: true,
        slug: true,
        logoUrl: true,
        status: true,
      },
    });
    if (!org) {
      return notFound("Organization not found");
    }

    if (
      org.status === OrganizationStatus.SUSPENDED ||
      org.status === OrganizationStatus.INACTIVE
    ) {
      return forbidden(
        `Cannot open Admin Console while "${org.name}" is ${org.status.toLowerCase()}. Activate it first.`,
      );
    }

    const membership = await prisma.organizationMembership.findUnique({
      where: {
        userId_organizationId: {
          userId: superAdmin.userId,
          organizationId: org.id,
        },
      },
      include: {
        employeeProfile: { select: { id: true, isActive: true, deletedAt: true } },
      },
    });

    const activeEmpId =
      membership?.employeeProfile &&
      !membership.employeeProfile.deletedAt &&
      membership.employeeProfile.isActive
        ? membership.employeeProfile.id
        : null;

    const tokens = await issueSessionTokens(
      {
        userId: superAdmin.userId,
        email: superAdmin.email,
        platformRole: PlatformRole.SUPER_ADMIN,
        organizationId: org.id,
        membershipId: membership?.isActive ? membership.id : null,
        orgRole: OrganizationRole.ORG_ADMIN,
        employeeId: activeEmpId,
      },
      "Super Admin Console Switch",
    );

    await writeAuditLog({
      organizationId: org.id,
      actorUserId: superAdmin.userId,
      action: "SUPER_ADMIN_ENTERED_ORG_CONSOLE",
      entityType: "Organization",
      entityId: org.id,
      afterData: { organizationCode: org.code, organizationName: org.name },
      req,
    });

    const response = NextResponse.json({
      success: true,
      data: {
        organization: org,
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
