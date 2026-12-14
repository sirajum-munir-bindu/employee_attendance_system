import { EmploymentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, forbidden, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin, toLegacyUserRole } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { employeeStatusSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = employeeStatusSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.employeeProfile.findFirst({
      where: { id, organizationId: admin.organizationId, deletedAt: null },
      include: { user: { select: { platformRole: true } } },
    });
    if (!existing) return notFound("Employee not found");
    if (existing.userId === admin.userId && !parsed.data.isActive) {
      return forbidden("Administrators cannot deactivate their own active account");
    }

    const now = new Date();
    const nextEmploymentStatus =
      parsed.data.employmentStatus ??
      (parsed.data.isActive ? EmploymentStatus.ACTIVE : EmploymentStatus.TERMINATED);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.organizationMembership.updateMany({
        where: { userId: existing.userId, organizationId: admin.organizationId },
        data: { isActive: parsed.data.isActive },
      });

      if (parsed.data.isActive) {
        await tx.user.update({
          where: { id: existing.userId },
          data: { isActive: true, deactivatedAt: null },
        });
      } else {
        await tx.refreshToken.updateMany({
          where: {
            userId: existing.userId,
            organizationId: admin.organizationId,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });

        const remainingActive = await tx.organizationMembership.count({
          where: { userId: existing.userId, isActive: true },
        });
        if (remainingActive === 0 && existing.user.platformRole !== "SUPER_ADMIN") {
          await tx.user.update({
            where: { id: existing.userId },
            data: { isActive: false, deactivatedAt: now },
          });
        }
      }

      const profile = await tx.employeeProfile.update({
        where: { id },
        data: {
          isActive: parsed.data.isActive,
          deactivatedAt: parsed.data.isActive ? null : now,
          employmentStatus: nextEmploymentStatus,
        },
        include: {
          user: { select: { id: true, email: true, isActive: true } },
          membership: { select: { role: true } },
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
        },
      });

      const resolvedRole = profile.membership?.role ?? "EMPLOYEE";
      return {
        ...profile,
        user: {
          ...profile.user,
          role: toLegacyUserRole(resolvedRole),
          orgRole: resolvedRole,
        },
      };
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: parsed.data.isActive ? "EMPLOYEE_ACTIVATED" : "EMPLOYEE_DEACTIVATED",
      entityType: "EmployeeProfile",
      entityId: id,
      beforeData: { isActive: existing.isActive, employmentStatus: existing.employmentStatus },
      afterData: { isActive: updated.isActive, employmentStatus: updated.employmentStatus },
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
