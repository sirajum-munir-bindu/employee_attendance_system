import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { OrganizationRole, OrganizationStatus, PlatformRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, tooManyRequests, unauthorized } from "@/lib/api-response";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  getAccessTokenTtlSeconds,
  getRefreshTokenTtlDays,
  hashToken,
  issueSessionTokens,
  verifyRefreshToken,
} from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { refreshSchema } from "@/lib/validators";

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`refresh:${ip}`, 30, 15 * 60 * 1000);
    if (!rl.allowed) {
      return tooManyRequests("Too many token refresh attempts", rl.retryAfterSeconds);
    }

    const body = await req.json().catch(() => ({}));
    const parsed = refreshSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Invalid refresh payload");
    }

    const cookieStore = await cookies();
    const rawRefresh =
      parsed.data.refreshToken || cookieStore.get(REFRESH_COOKIE_NAME)?.value;
    if (!rawRefresh) {
      return unauthorized("Refresh token missing");
    }

    let claims: { sub: string; jti: string };
    try {
      claims = await verifyRefreshToken(rawRefresh);
    } catch {
      return unauthorized("Invalid or expired refresh token");
    }

    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawRefresh) },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            platformRole: true,
            isActive: true,
          },
        },
        organization: {
          select: { id: true, status: true },
        },
        membership: {
          select: {
            id: true,
            role: true,
            isActive: true,
            employeeProfile: { select: { id: true, isActive: true, deletedAt: true } },
          },
        },
      },
    });

    if (
      !tokenRecord ||
      tokenRecord.revokedAt ||
      tokenRecord.expiresAt <= new Date() ||
      tokenRecord.userId !== claims.sub
    ) {
      return unauthorized("Refresh token has been revoked or expired");
    }

    if (!tokenRecord.user.isActive) {
      return unauthorized("Account is deactivated");
    }

    // Resolve active organization & membership if token is org-scoped
    let resolvedOrgId = tokenRecord.organizationId;
    let resolvedMembership = tokenRecord.membership;

    if (!resolvedMembership && resolvedOrgId) {
      resolvedMembership = await prisma.organizationMembership.findUnique({
        where: {
          userId_organizationId: {
            userId: tokenRecord.userId,
            organizationId: resolvedOrgId,
          },
        },
        select: {
          id: true,
          role: true,
          isActive: true,
          employeeProfile: { select: { id: true, isActive: true, deletedAt: true } },
        },
      });
    }

    if (resolvedOrgId) {
      const isSuperAdminOrgSession =
        tokenRecord.user.platformRole === PlatformRole.SUPER_ADMIN && !resolvedMembership;

      if (
        !tokenRecord.organization ||
        tokenRecord.organization.status === OrganizationStatus.SUSPENDED ||
        tokenRecord.organization.status === OrganizationStatus.INACTIVE ||
        (!isSuperAdminOrgSession && (!resolvedMembership || !resolvedMembership.isActive))
      ) {
        return unauthorized("Organization access is no longer active");
      }
    } else if (tokenRecord.user.platformRole !== PlatformRole.SUPER_ADMIN) {
      // Fallback for migrated refresh tokens created before multi-tenancy
      const defaultMem = await prisma.organizationMembership.findFirst({
        where: { userId: tokenRecord.userId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { joinedAt: "asc" }],
        select: {
          id: true,
          organizationId: true,
          role: true,
          isActive: true,
          employeeProfile: { select: { id: true, isActive: true, deletedAt: true } },
        },
      });
      if (!defaultMem) {
        return unauthorized("No active organization membership");
      }
      resolvedOrgId = defaultMem.organizationId;
      resolvedMembership = defaultMem;
    }

    const empProfile =
      resolvedMembership?.employeeProfile ??
      (resolvedOrgId
        ? await prisma.employeeProfile.findUnique({
            where: {
              organizationId_userId: {
                organizationId: resolvedOrgId,
                userId: tokenRecord.userId,
              },
            },
            select: { id: true, isActive: true, deletedAt: true },
          })
        : null);

    if (empProfile && (empProfile.deletedAt || !empProfile.isActive)) {
      return unauthorized("Employee profile is deactivated");
    }

    await prisma.refreshToken.update({
      where: { id: tokenRecord.id },
      data: { revokedAt: new Date() },
    });

    const tokens = await issueSessionTokens(
      {
        userId: tokenRecord.user.id,
        email: tokenRecord.user.email,
        platformRole: tokenRecord.user.platformRole,
        organizationId: resolvedOrgId,
        membershipId: resolvedMembership?.id ?? null,
        orgRole:
          resolvedMembership?.role ??
          (resolvedOrgId && tokenRecord.user.platformRole === PlatformRole.SUPER_ADMIN
            ? OrganizationRole.ORG_ADMIN
            : null),
        employeeId: empProfile?.id ?? null,
      },
      tokenRecord.deviceInfo ?? undefined,
    );

    const response = NextResponse.json({
      success: true,
      data: tokens,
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
