import { NextResponse } from "next/server";
import { cookies } from "next/headers";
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
          include: {
            employeeProfile: {
              select: { id: true, isActive: true },
            },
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

    if (
      !tokenRecord.user.isActive ||
      (tokenRecord.user.employeeProfile && !tokenRecord.user.employeeProfile.isActive)
    ) {
      return unauthorized("Account is deactivated");
    }

    // Rotate refresh token
    await prisma.refreshToken.update({
      where: { id: tokenRecord.id },
      data: { revokedAt: new Date() },
    });

    const tokens = await issueSessionTokens(
      tokenRecord.user,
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
