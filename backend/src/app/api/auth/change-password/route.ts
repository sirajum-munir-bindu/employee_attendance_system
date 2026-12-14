import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, ok, unauthorized } from "@/lib/api-response";
import { getUserClaims, hashPassword, verifyPassword } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

const schema = z.object({
  currentPassword: z.string().min(6),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export async function POST(req: Request) {
  try {
    const claims = await getUserClaims(req);
    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const user = await prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user || !user.isActive) {
      return unauthorized("Account is inactive or does not exist");
    }

    const matches = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!matches) {
      return badRequest("Current password is incorrect");
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });

    await writeAuditLog({
      organizationId: claims.organizationId ?? null,
      actorUserId: user.id,
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: user.id,
      req,
    });

    return ok({ message: "Password updated successfully" });
  } catch (err) {
    return handleApiError(err);
  }
}
