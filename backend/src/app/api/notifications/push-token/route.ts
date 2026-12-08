import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, ok } from "@/lib/api-response";
import { requireAuth } from "@/lib/auth";

const tokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(10)
    .max(255)
    .refine(
      (t) => t.startsWith("ExponentPushToken[") || t.startsWith("ExpoPushToken["),
      "Invalid Expo push token format",
    ),
});

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = tokenSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Invalid push token", parsed.error.flatten().fieldErrors);
    }

    const token = parsed.data.token;

    // Detach this device token from any previous user before assigning to the active user
    await prisma.$transaction([
      prisma.user.updateMany({
        where: { expoPushToken: token, id: { not: ctx.userId } },
        data: { expoPushToken: null },
      }),
      prisma.user.update({
        where: { id: ctx.userId },
        data: { expoPushToken: token },
      }),
    ]);

    return ok({ saved: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = z.object({ remindersEnabled: z.boolean() }).safeParse(body);
    if (!parsed.success) {
      return badRequest("Invalid reminder preference");
    }

    await prisma.user.update({
      where: { id: ctx.userId },
      data: { remindersEnabled: parsed.data.remindersEnabled },
    });

    return ok({ remindersEnabled: parsed.data.remindersEnabled });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await requireAuth(req);
    await prisma.user.update({
      where: { id: ctx.userId },
      data: { expoPushToken: null },
    });
    return ok({ cleared: true });
  } catch (err) {
    return handleApiError(err);
  }
}
