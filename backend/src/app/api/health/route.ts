import { prisma } from "@/lib/prisma";
import { ok, handleApiError } from "@/lib/api-response";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    await prisma.user.findFirst({
      select: { id: true, expoPushToken: true, remindersEnabled: true },
    });
    await prisma.attendance.findFirst({
      select: { id: true, accumulatedSeconds: true, isOnHold: true },
    });
    await prisma.meeting.findFirst({ select: { id: true } });
    await prisma.notice.findFirst({ select: { id: true } });
    const userCount = await prisma.user.count();

    const isProd = process.env.NODE_ENV === "production";
    const missingEnv: string[] = [];
    if (!process.env.DATABASE_URL) missingEnv.push("DATABASE_URL");
    if (isProd && !process.env.JWT_ACCESS_SECRET) missingEnv.push("JWT_ACCESS_SECRET");
    if (isProd && !process.env.JWT_REFRESH_SECRET) missingEnv.push("JWT_REFRESH_SECRET");

    return ok({
      status: missingEnv.length === 0 ? "healthy" : "misconfigured",
      database: "connected",
      schema: "synced",
      hasUsers: userCount > 0,
      missingEnv,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
