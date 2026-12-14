import { PlatformRole, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  badRequest,
  conflict,
  forbidden,
  handleApiError,
  notFound,
  ok,
} from "@/lib/api-response";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { platformUserUpdateSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = platformUserUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return notFound("User not found");

    if (id === superAdmin.userId) {
      if (parsed.data.isActive === false || parsed.data.platformRole === PlatformRole.USER) {
        return forbidden("You cannot deactivate or downgrade your own Super Admin account");
      }
    }

    const nextPlatformRole = parsed.data.platformRole ?? existing.platformRole;
    const nextIsActive = parsed.data.isActive ?? existing.isActive;

    // Ensure at least one active Super Admin remains on the platform
    if (
      existing.platformRole === PlatformRole.SUPER_ADMIN &&
      existing.isActive &&
      (nextPlatformRole !== PlatformRole.SUPER_ADMIN || !nextIsActive)
    ) {
      const otherActiveAdmins = await prisma.user.count({
        where: {
          platformRole: PlatformRole.SUPER_ADMIN,
          isActive: true,
          id: { not: id },
        },
      });
      if (otherActiveAdmins === 0) {
        return forbidden("At least one active Super Admin account must remain on the platform");
      }
    }

    if (parsed.data.email && parsed.data.email !== existing.email) {
      const emailOwner = await prisma.user.findUnique({
        where: { email: parsed.data.email },
        select: { id: true },
      });
      if (emailOwner && emailOwner.id !== id) {
        return conflict("This email address is already assigned to another user");
      }
    }

    const nextPassword =
      typeof parsed.data.password === "string" && parsed.data.password.trim().length > 0
        ? await hashPassword(parsed.data.password)
        : undefined;

    const data: Prisma.UserUpdateInput = {
      ...(parsed.data.email !== undefined ? { email: parsed.data.email } : {}),
      ...(nextPassword ? { passwordHash: nextPassword } : {}),
      ...(parsed.data.platformRole !== undefined
        ? { platformRole: parsed.data.platformRole }
        : {}),
      ...(parsed.data.isActive !== undefined
        ? {
            isActive: parsed.data.isActive,
            deactivatedAt: parsed.data.isActive ? null : new Date(),
          }
        : {}),
    };

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.user.update({
        where: { id },
        data,
        select: {
          id: true,
          email: true,
          platformRole: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
        },
      });

      // Revoke active refresh tokens if account disabled, downgraded, or password changed
      if (nextPassword || parsed.data.isActive === false || parsed.data.platformRole === PlatformRole.USER) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return saved;
    });

    await writeAuditLog({
      organizationId: null,
      actorUserId: superAdmin.userId,
      action:
        existing.platformRole === PlatformRole.SUPER_ADMIN ||
        updated.platformRole === PlatformRole.SUPER_ADMIN
          ? "SUPER_ADMIN_UPDATED"
          : "PLATFORM_USER_UPDATED",
      entityType: "User",
      entityId: updated.id,
      beforeData: {
        email: existing.email,
        platformRole: existing.platformRole,
        isActive: existing.isActive,
      },
      afterData: {
        email: updated.email,
        platformRole: updated.platformRole,
        isActive: updated.isActive,
        passwordChanged: Boolean(nextPassword),
      },
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const { id } = await context.params;

    if (id === superAdmin.userId) {
      return forbidden("You cannot delete your own active Super Admin account");
    }

    const existing = await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, platformRole: true, isActive: true },
    });
    if (!existing) return notFound("User not found");

    if (existing.platformRole === PlatformRole.SUPER_ADMIN && existing.isActive) {
      const otherActiveAdmins = await prisma.user.count({
        where: {
          platformRole: PlatformRole.SUPER_ADMIN,
          isActive: true,
          id: { not: id },
        },
      });
      if (otherActiveAdmins === 0) {
        return forbidden("Cannot delete the last active Super Admin account");
      }
    }

    await prisma.$transaction(async (tx) => {
      // Clear non-cascading reviewer/unlocker foreign keys before deleting user
      await tx.attendanceCorrectionRequest.updateMany({
        where: { reviewedById: id },
        data: { reviewedById: null },
      });
      await tx.leaveRequest.updateMany({
        where: { reviewedById: id },
        data: { reviewedById: null },
      });
      await tx.workReport.updateMany({
        where: { unlockedById: id },
        data: { unlockedById: null },
      });
      await tx.user.delete({ where: { id } });
    });

    await writeAuditLog({
      organizationId: null,
      actorUserId: superAdmin.userId,
      action:
        existing.platformRole === PlatformRole.SUPER_ADMIN
          ? "SUPER_ADMIN_DELETED"
          : "PLATFORM_USER_DELETED",
      entityType: "User",
      entityId: existing.id,
      beforeData: {
        email: existing.email,
        platformRole: existing.platformRole,
        isActive: existing.isActive,
      },
      req,
    });

    return ok({ deleted: true, id: existing.id, email: existing.email });
  } catch (err) {
    return handleApiError(err);
  }
}
