import { NextResponse } from "next/server";
import { OrganizationStatus, PlatformRole, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  badRequest,
  forbidden,
  handleApiError,
  tooManyRequests,
  unauthorized,
} from "@/lib/api-response";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  getAccessTokenTtlSeconds,
  getRefreshTokenTtlDays,
  issueSessionTokens,
  signOrgSelectionToken,
  toLegacyUserRole,
  verifyPassword,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getOrganizationSubscriptionSummary } from "@/lib/tenant";
import { loginSchema } from "@/lib/validators";

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`login:${ip}`, 15, 15 * 60 * 1000);
    if (!rl.allowed) {
      return tooManyRequests(
        "Too many login attempts. Please wait before trying again.",
        rl.retryAfterSeconds,
      );
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return badRequest("Invalid JSON request body");
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const { email, password, organizationId, deviceInfo } = parsed.data;
    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          where: { isActive: true },
          orderBy: [{ isDefault: "desc" }, { joinedAt: "asc" }],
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

    if (!user) {
      return unauthorized("Invalid email or password");
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return unauthorized("Invalid email or password");
    }

    if (!user.isActive) {
      return unauthorized("Your account has been deactivated. Contact your Administrator.");
    }

    // Filter memberships belonging to organizations that are not suspended/inactive
    const activeOrgMemberships = user.memberships.filter(
      (m) =>
        m.organization.status !== OrganizationStatus.SUSPENDED &&
        m.organization.status !== OrganizationStatus.INACTIVE,
    );

    const resolveEmpForMembership = (m: (typeof user.memberships)[number]) =>
      m.employeeProfile ??
      user.employeeProfiles.find((ep) => ep.organizationId === m.organizationId) ??
      null;

    // Platform-only Super Admin (0 organization memberships)
    if (user.platformRole === PlatformRole.SUPER_ADMIN && activeOrgMemberships.length === 0 && !organizationId) {
      const tokens = await issueSessionTokens(
        {
          userId: user.id,
          email: user.email,
          platformRole: user.platformRole,
          organizationId: null,
          membershipId: null,
          orgRole: null,
          employeeId: null,
        },
        deviceInfo,
      );

      await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      await writeAuditLog({
        organizationId: null,
        actorUserId: user.id,
        action: "SUPER_ADMIN_LOGIN",
        entityType: "User",
        entityId: user.id,
        afterData: { email: user.email, platformRole: user.platformRole },
        req,
      });

      const response = NextResponse.json({
        success: true,
        data: {
          requiresOrgSelection: false,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresIn: tokens.expiresIn,
          organization: null,
          subscription: null,
          memberships: [],
          user: {
            id: user.id,
            email: user.email,
            platformRole: user.platformRole,
            role: UserRole.ADMIN,
            orgRole: null,
            organizationId: null,
            employee: null,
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
    }

    if (activeOrgMemberships.length === 0) {
      if (user.memberships.length > 0) {
        return forbidden("Your organization account is currently suspended or inactive. Contact platform support.");
      }
      return forbidden("Your account is not assigned to any active organization.");
    }

    // Multiple organizations: require explicit selection unless organizationId was passed
    if (!organizationId && activeOrgMemberships.length > 1) {
      const selectionToken = await signOrgSelectionToken(user.id, user.email);
      const selectable = activeOrgMemberships.map((m) => {
        const emp = resolveEmpForMembership(m);
        return {
          id: m.organization.id,
          code: m.organization.code,
          name: m.organization.name,
          slug: m.organization.slug,
          logoUrl: m.organization.logoUrl,
          status: m.organization.status,
          membershipId: m.id,
          orgRole: m.role,
          role: toLegacyUserRole(m.role),
          employeeCode: emp?.employeeCode ?? null,
          fullName: emp?.fullName ?? null,
        };
      });

      return NextResponse.json({
        success: true,
        data: {
          requiresOrgSelection: true,
          selectionToken,
          platformRole: user.platformRole,
          organizations: selectable,
        },
      });
    }

    const chosen = organizationId
      ? activeOrgMemberships.find((m) => m.organizationId === organizationId)
      : activeOrgMemberships[0];

    if (!chosen) {
      return forbidden("You do not have active access to the requested organization");
    }

    const employee = resolveEmpForMembership(chosen);
    if (employee && (employee.deletedAt || !employee.isActive)) {
      return unauthorized("Your employee profile in this organization has been deactivated. Contact HR or Admin.");
    }

    const tokens = await issueSessionTokens(
      {
        userId: user.id,
        email: user.email,
        platformRole: user.platformRole,
        organizationId: chosen.organizationId,
        membershipId: chosen.id,
        orgRole: chosen.role,
        employeeId: employee?.id ?? null,
      },
      deviceInfo,
    );

    const [subscription] = await Promise.all([
      getOrganizationSubscriptionSummary(chosen.organizationId),
      prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
    ]);

    await writeAuditLog({
      organizationId: chosen.organizationId,
      actorUserId: user.id,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: user.id,
      afterData: {
        email: user.email,
        organizationCode: chosen.organization.code,
        orgRole: chosen.role,
      },
      req,
    });

    const membershipsSummary = activeOrgMemberships.map((m) => ({
      organizationId: m.organization.id,
      code: m.organization.code,
      name: m.organization.name,
      logoUrl: m.organization.logoUrl,
      status: m.organization.status,
      orgRole: m.role,
      role: toLegacyUserRole(m.role),
    }));

    const legacyRole = toLegacyUserRole(chosen.role);

    const response = NextResponse.json({
      success: true,
      data: {
        requiresOrgSelection: false,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        organization: chosen.organization,
        subscription,
        memberships: membershipsSummary,
        user: {
          id: user.id,
          email: user.email,
          platformRole: user.platformRole,
          role: legacyRole,
          orgRole: chosen.role,
          organizationId: chosen.organizationId,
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
