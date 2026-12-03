import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-response";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  hashToken,
} from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const cookieStore = await cookies();
    const rawRefresh =
      (typeof body?.refreshToken === "string" && body.refreshToken) ||
      cookieStore.get(REFRESH_COOKIE_NAME)?.value;

    if (rawRefresh) {
      await prisma.refreshToken.updateMany({
        where: {
          tokenHash: hashToken(rawRefresh),
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }

    const res = NextResponse.json({
      success: true,
      data: { message: "Logged out successfully" },
    });
    res.cookies.delete(ACCESS_COOKIE_NAME);
    res.cookies.delete(REFRESH_COOKIE_NAME);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
