import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, ok } from "@/lib/api-response";
import { hashPassword, requireAuth, verifyPassword } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

const schema = z.object({
  currentPassword: z.string().min(6),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    const matches = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!matches) {
      return badRequest("Current password is incorrect");
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await prisma.user.update({
      where: { id: ctx.userId },
      data: { passwordHash: newHash },
    });

    await writeAuditLog({
      actorUserId: ctx.userId,
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: ctx.userId,
      req,
    });

    return ok({ message: "Password updated successfully" });
  } catch (err) {
    return handleApiError(err);
  }
}
