import { EmploymentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, forbidden, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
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

    const existing = await prisma.employeeProfile.findUnique({ where: { id } });
    if (!existing) return notFound("Employee not found");
    if (existing.userId === admin.userId && !parsed.data.isActive) {
      return forbidden("Administrators cannot deactivate their own active account");
    }

    const now = new Date();
    const nextEmploymentStatus =
      parsed.data.employmentStatus ??
      (parsed.data.isActive ? EmploymentStatus.ACTIVE : EmploymentStatus.TERMINATED);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.userId },
        data: {
          isActive: parsed.data.isActive,
          deactivatedAt: parsed.data.isActive ? null : now,
        },
      });

      if (!parsed.data.isActive) {
        await tx.refreshToken.updateMany({
          where: { userId: existing.userId, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      return tx.employeeProfile.update({
        where: { id },
        data: {
          isActive: parsed.data.isActive,
          deactivatedAt: parsed.data.isActive ? null : now,
          employmentStatus: nextEmploymentStatus,
        },
        include: {
          user: { select: { id: true, email: true, role: true, isActive: true } },
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
        },
      });
    });

    await writeAuditLog({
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
