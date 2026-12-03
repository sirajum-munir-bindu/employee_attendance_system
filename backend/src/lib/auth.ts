import crypto from "crypto";
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { UserRole } from "@prisma/client";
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

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  email: string;
  employeeId?: string;
}

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  const ttl = getAccessTokenTtlSeconds();
  return new SignJWT({
    role: payload.role,
    email: payload.email,
    employeeId: payload.employeeId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(getAccessSecret());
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
    role: payload.role as UserRole,
    email: String(payload.email || ""),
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

export function isAdminRole(role: UserRole): boolean {
  return role === UserRole.ADMIN || role === UserRole.HR_MANAGER;
}

export interface AuthenticatedContext {
  userId: string;
  email: string;
  role: UserRole;
  employeeId: string | null;
  employeeCode: string | null;
  fullName: string | null;
  departmentId: string | null;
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

export async function requireAuth(req?: Request): Promise<AuthenticatedContext> {
  const token = await extractBearerOrCookieToken(req);
  if (!token) {
    throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
  }

  let claims: AccessTokenPayload;
  try {
    claims = await verifyAccessToken(token);
  } catch {
    throw new HttpError(401, "UNAUTHORIZED", "Invalid or expired access token");
  }

  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    include: {
      employeeProfile: {
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          departmentId: true,
          isActive: true,
        },
      },
    },
  });

  if (!user || !user.isActive) {
    throw new HttpError(401, "ACCOUNT_DISABLED", "Account is inactive or does not exist");
  }
  if (user.employeeProfile && !user.employeeProfile.isActive) {
    throw new HttpError(401, "ACCOUNT_DISABLED", "Employee profile has been deactivated");
  }

  return {
    userId: user.id,
    email: user.email,
    role: user.role,
    employeeId: user.employeeProfile?.id ?? null,
    employeeCode: user.employeeProfile?.employeeCode ?? null,
    fullName: user.employeeProfile?.fullName ?? null,
    departmentId: user.employeeProfile?.departmentId ?? null,
  };
}

export async function requireEmployeeAuth(req?: Request): Promise<AuthenticatedContext & { employeeId: string }> {
  const ctx = await requireAuth(req);
  if (!ctx.employeeId) {
    throw new HttpError(403, "FORBIDDEN", "No active employee profile is linked to this account");
  }
  return { ...ctx, employeeId: ctx.employeeId };
}

export async function requireAdmin(req?: Request): Promise<AuthenticatedContext> {
  const ctx = await requireAuth(req);
  if (!isAdminRole(ctx.role)) {
    throw new HttpError(403, "FORBIDDEN", "Administrator or HR Manager privileges required");
  }
  return ctx;
}

export async function issueSessionTokens(user: {
  id: string;
  email: string;
  role: UserRole;
  employeeProfile?: { id: string } | null;
}, deviceInfo?: string) {
  const tokenId = crypto.randomUUID();
  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      employeeId: user.employeeProfile?.id,
    }),
    signRefreshToken(user.id, tokenId),
  ]);

  const expiresAt = new Date(Date.now() + getRefreshTokenTtlDays() * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: {
      id: tokenId,
      userId: user.id,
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
