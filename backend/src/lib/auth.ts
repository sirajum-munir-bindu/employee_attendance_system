import crypto from "crypto";
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import {
  OrganizationRole,
  OrganizationStatus,
  PlatformRole,
  UserRole,
} from "@prisma/client";
import { prisma } from "./prisma";
import { HttpError } from "./api-response";

export const ACCESS_COOKIE_NAME = "wp_access_token";
export const REFRESH_COOKIE_NAME = "wp_refresh_token";

function getSecret(envVar: string, devFallback: string): Uint8Array {
  const val = process.env[envVar];
  if (!val) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(`Missing required environment variable: ${envVar}`);
    }
    return new TextEncoder().encode(devFallback);
  }
  return new TextEncoder().encode(val);
}

function getAccessSecret(): Uint8Array {
  return getSecret("JWT_ACCESS_SECRET", "dev-local-access-secret-only-for-non-prod-use");
}

function getRefreshSecret(): Uint8Array {
  return getSecret("JWT_REFRESH_SECRET", "dev-local-refresh-secret-only-for-non-prod-use");
}

export function getAccessTokenTtlSeconds(): number {
  const parsed = Number(process.env.ACCESS_TOKEN_TTL_SECONDS || "900");
  return Number.isFinite(parsed) && parsed > 60 ? parsed : 900;
}

export function getRefreshTokenTtlDays(): number {
  const parsed = Number(process.env.REFRESH_TOKEN_TTL_DAYS || "30");
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 30;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function toLegacyUserRole(orgRole: OrganizationRole): UserRole {
  if (orgRole === OrganizationRole.ORG_ADMIN) return UserRole.ADMIN;
  if (orgRole === OrganizationRole.HR_MANAGER) return UserRole.HR_MANAGER;
  return UserRole.EMPLOYEE;
}

export function toOrganizationRole(role: string | undefined | null): OrganizationRole {
  if (role === "ORG_ADMIN" || role === "ADMIN") return OrganizationRole.ORG_ADMIN;
  if (role === "HR_MANAGER") return OrganizationRole.HR_MANAGER;
  return OrganizationRole.EMPLOYEE;
}

export function isAdminRole(role: UserRole | OrganizationRole | string): boolean {
  return (
    role === UserRole.ADMIN ||
    role === UserRole.HR_MANAGER ||
    role === OrganizationRole.ORG_ADMIN ||
    role === OrganizationRole.HR_MANAGER
  );
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  platformRole: PlatformRole;
  organizationId?: string;
  membershipId?: string;
  orgRole?: OrganizationRole;
  role: UserRole;
  employeeId?: string;
}

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  const ttl = getAccessTokenTtlSeconds();
  return new SignJWT({
    email: payload.email,
    platformRole: payload.platformRole,
    organizationId: payload.organizationId,
    membershipId: payload.membershipId,
    orgRole: payload.orgRole,
    role: payload.role,
    employeeId: payload.employeeId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(getAccessSecret());
}

export async function signOrgSelectionToken(userId: string, email: string): Promise<string> {
  return new SignJWT({ email, typ: "org_selection" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(getAccessSecret());
}

export async function verifyOrgSelectionToken(token: string): Promise<{ sub: string; email: string }> {
  const { payload } = await jwtVerify(token, getAccessSecret());
  if (!payload.sub || payload.typ !== "org_selection") {
    throw new HttpError(401, "UNAUTHORIZED", "Invalid or expired organization selection token");
  }
  return { sub: payload.sub, email: String(payload.email || "") };
}

export async function signRefreshToken(userId: string, tokenId: string): Promise<string> {
  const ttlDays = getRefreshTokenTtlDays();
  return new SignJWT({ jti: tokenId, typ: "refresh" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${ttlDays}d`)
    .sign(getRefreshSecret());
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, getAccessSecret());
  if (!payload.sub) {
    throw new HttpError(401, "UNAUTHORIZED", "Invalid access token");
  }
  return {
    sub: payload.sub,
    email: String(payload.email || ""),
    platformRole: (payload.platformRole as PlatformRole) || PlatformRole.USER,
    organizationId: payload.organizationId ? String(payload.organizationId) : undefined,
    membershipId: payload.membershipId ? String(payload.membershipId) : undefined,
    orgRole: payload.orgRole ? (payload.orgRole as OrganizationRole) : undefined,
    role: (payload.role as UserRole) || UserRole.EMPLOYEE,
    employeeId: payload.employeeId ? String(payload.employeeId) : undefined,
  };
}

export async function verifyRefreshToken(token: string): Promise<{ sub: string; jti: string }> {
  const { payload } = await jwtVerify(token, getRefreshSecret());
  if (!payload.sub || !payload.jti || payload.typ !== "refresh") {
    throw new HttpError(401, "UNAUTHORIZED", "Invalid refresh token");
  }
  return { sub: payload.sub, jti: String(payload.jti) };
}

export interface OrganizationSummary {
  id: string;
  code: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  status: OrganizationStatus;
}

export interface AuthenticatedContext {
  userId: string;
  email: string;
  platformRole: PlatformRole;
  organizationId: string;
  membershipId: string;
  orgRole: OrganizationRole;
  role: UserRole;
  employeeId: string | null;
  employeeCode: string | null;
  fullName: string | null;
  departmentId: string | null;
  organization: OrganizationSummary;
}

export interface SuperAdminContext {
  userId: string;
  email: string;
  platformRole: PlatformRole;
  organizationId: string | null;
}

export async function extractBearerOrCookieToken(req?: Request): Promise<string | null> {
  if (req) {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      return authHeader.slice(7).trim();
    }
  }
  try {
    const cookieStore = await cookies();
    return cookieStore.get(ACCESS_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

export async function getUserClaims(req?: Request): Promise<AccessTokenPayload> {
  const token = await extractBearerOrCookieToken(req);
  if (!token) {
    throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
  }
  try {
    return await verifyAccessToken(token);
  } catch {
    throw new HttpError(401, "UNAUTHORIZED", "Invalid or expired access token");
  }
}

/**
 * Validates that the caller is an authenticated platform Super Admin.
 */
export async function requireSuperAdmin(req?: Request): Promise<SuperAdminContext> {
  const claims = await getUserClaims(req);
  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    select: { id: true, email: true, platformRole: true, isActive: true },
  });

  if (!user || !user.isActive) {
    throw new HttpError(401, "ACCOUNT_DISABLED", "Account is inactive or does not exist");
  }
  if (user.platformRole !== PlatformRole.SUPER_ADMIN) {
    throw new HttpError(403, "FORBIDDEN", "Super Admin privileges required");
  }

  return {
    userId: user.id,
    email: user.email,
    platformRole: user.platformRole,
    organizationId: claims.organizationId ?? null,
  };
}

/**
 * Validates an organization-scoped session. Always derives organizationId from verified
 * JWT + database membership/organization checks—never from client request parameters.
 */
export async function requireAuth(req?: Request): Promise<AuthenticatedContext> {
  const claims = await getUserClaims(req);

  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    select: {
      id: true,
      email: true,
      platformRole: true,
      isActive: true,
    },
  });

  if (!user || !user.isActive) {
    throw new HttpError(401, "ACCOUNT_DISABLED", "Account is inactive or does not exist");
  }

  if (!claims.organizationId) {
    throw new HttpError(
      403,
      "ORGANIZATION_REQUIRED",
      "No active organization context selected for this session",
    );
  }

  const membership = await prisma.organizationMembership.findUnique({
    where: {
      userId_organizationId: {
        userId: user.id,
        organizationId: claims.organizationId,
      },
    },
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
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          departmentId: true,
          isActive: true,
          deletedAt: true,
        },
      },
    },
  });

  if (!membership) {
    if (
      user.platformRole === PlatformRole.SUPER_ADMIN &&
      claims.orgRole === OrganizationRole.ORG_ADMIN
    ) {
      const org = await prisma.organization.findUnique({
        where: { id: claims.organizationId },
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
        throw new HttpError(404, "NOT_FOUND", "Organization not found");
      }
      if (
        org.status === OrganizationStatus.SUSPENDED ||
        org.status === OrganizationStatus.INACTIVE
      ) {
        throw new HttpError(
          403,
          "ORGANIZATION_SUSPENDED",
          `Organization account is currently ${org.status.toLowerCase()}. Activate it first from Super Admin.`,
        );
      }

      return {
        userId: user.id,
        email: user.email,
        platformRole: user.platformRole,
        organizationId: org.id,
        membershipId: "super-admin-access",
        orgRole: OrganizationRole.ORG_ADMIN,
        role: UserRole.ADMIN,
        employeeId: null,
        employeeCode: null,
        fullName: null,
        departmentId: null,
        organization: org,
      };
    }

    throw new HttpError(
      403,
      "MEMBERSHIP_INACTIVE",
      "You do not have an active membership in this organization",
    );
  }

  if (!membership.isActive) {
    throw new HttpError(403, "MEMBERSHIP_INACTIVE", "You do not have an active membership in this organization");
  }

  if (
    membership.organization.status === OrganizationStatus.SUSPENDED ||
    membership.organization.status === OrganizationStatus.INACTIVE
  ) {
    throw new HttpError(
      403,
      "ORGANIZATION_SUSPENDED",
      `Organization account is currently ${membership.organization.status.toLowerCase()}. Contact platform support.`,
    );
  }

  // Fallback lookup by (organizationId, userId) in case membershipId link was not populated
  const employee =
    membership.employeeProfile ??
    (await prisma.employeeProfile.findUnique({
      where: {
        organizationId_userId: {
          organizationId: membership.organizationId,
          userId: user.id,
        },
      },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        departmentId: true,
        isActive: true,
        deletedAt: true,
      },
    }));

  if (employee && (employee.deletedAt || !employee.isActive)) {
    throw new HttpError(401, "ACCOUNT_DISABLED", "Employee profile has been deactivated");
  }

  const legacyRole = toLegacyUserRole(membership.role);

  return {
    userId: user.id,
    email: user.email,
    platformRole: user.platformRole,
    organizationId: membership.organizationId,
    membershipId: membership.id,
    orgRole: membership.role,
    role: legacyRole,
    employeeId: employee?.id ?? null,
    employeeCode: employee?.employeeCode ?? null,
    fullName: employee?.fullName ?? null,
    departmentId: employee?.departmentId ?? null,
    organization: membership.organization,
  };
}

export async function requireEmployeeAuth(
  req?: Request,
): Promise<AuthenticatedContext & { employeeId: string }> {
  const ctx = await requireAuth(req);
  if (!ctx.employeeId) {
    throw new HttpError(403, "FORBIDDEN", "No active employee profile is linked to this account in this organization");
  }
  return { ...ctx, employeeId: ctx.employeeId };
}

export async function requireAdmin(req?: Request): Promise<AuthenticatedContext> {
  const ctx = await requireAuth(req);
  if (!isAdminRole(ctx.orgRole)) {
    throw new HttpError(403, "FORBIDDEN", "Organization Administrator or HR Manager privileges required");
  }
  return ctx;
}

export async function issueSessionTokens(
  params: {
    userId: string;
    email: string;
    platformRole: PlatformRole;
    organizationId?: string | null;
    membershipId?: string | null;
    orgRole?: OrganizationRole | null;
    employeeId?: string | null;
  },
  deviceInfo?: string,
) {
  const tokenId = crypto.randomUUID();
  const effectiveRole = params.orgRole
    ? toLegacyUserRole(params.orgRole)
    : params.platformRole === PlatformRole.SUPER_ADMIN
      ? UserRole.ADMIN
      : UserRole.EMPLOYEE;

  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken({
      sub: params.userId,
      email: params.email,
      platformRole: params.platformRole,
      organizationId: params.organizationId ?? undefined,
      membershipId: params.membershipId ?? undefined,
      orgRole: params.orgRole ?? undefined,
      role: effectiveRole,
      employeeId: params.employeeId ?? undefined,
    }),
    signRefreshToken(params.userId, tokenId),
  ]);

  const expiresAt = new Date(Date.now() + getRefreshTokenTtlDays() * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: {
      id: tokenId,
      userId: params.userId,
      organizationId: params.organizationId ?? null,
      membershipId: params.membershipId ?? null,
      tokenHash: hashToken(refreshToken),
      deviceInfo: deviceInfo ?? null,
      expiresAt,
    },
  });

  return {
    accessToken,
    refreshToken,
    expiresIn: getAccessTokenTtlSeconds(),
  };
}
