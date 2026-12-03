import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, tooManyRequests, unauthorized } from "@/lib/api-response";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  getAccessTokenTtlSeconds,
  getRefreshTokenTtlDays,
  issueSessionTokens,
  verifyPassword,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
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

    const { email, password, deviceInfo } = parsed.data;
    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        employeeProfile: {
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

    if (!user.isActive || (user.employeeProfile && !user.employeeProfile.isActive)) {
      return unauthorized("Your account has been deactivated. Contact HR or Admin.");
    }

    const tokens = await issueSessionTokens(user, deviceInfo);

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await writeAuditLog({
      actorUserId: user.id,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: user.id,
      afterData: { email: user.email, role: user.role },
      req,
    });

    const response = NextResponse.json({
      success: true,
      data: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          employee: user.employeeProfile
            ? {
                id: user.employeeProfile.id,
                employeeCode: user.employeeProfile.employeeCode,
                fullName: user.employeeProfile.fullName,
                phone: user.employeeProfile.phone,
                avatarUrl: user.employeeProfile.avatarUrl,
                department: user.employeeProfile.department,
                designation: user.employeeProfile.designation,
                defaultShift: user.employeeProfile.defaultShift,
                employmentStatus: user.employeeProfile.employmentStatus,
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
