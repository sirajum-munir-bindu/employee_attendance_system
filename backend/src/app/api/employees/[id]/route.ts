import { EmploymentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, forbidden, handleApiError, notFound, ok } from "@/lib/api-response";
import {
  isAdminRole,
  requireAdmin,
  requireAuth,
  toLegacyUserRole,
  toOrganizationRole,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { assertTenantEntitiesBelongToOrg } from "@/lib/tenant";
import { getLocalDateString, parseDateOnly } from "@/lib/timezone";
import { updateEmployeeSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;
    const isAdmin = isAdminRole(ctx.orgRole);
    const isSelf = ctx.employeeId === id;

    const employee = await prisma.employeeProfile.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, title: true } },
        defaultShift: { select: { id: true, name: true, code: true, startTime: true, endTime: true } },
        user: { select: { id: true, email: true, isActive: true, lastLoginAt: true } },
        membership: { select: { role: true, isActive: true } },
      },
    });

    if (!employee || employee.deletedAt) return notFound("Employee not found");
    if (!isAdmin && !employee.isActive) return notFound("Employee not found");

    if (isAdmin || isSelf) {
      const effectiveRole = employee.membership
        ? toLegacyUserRole(employee.membership.role)
        : "EMPLOYEE";
      return ok({
        ...employee,
        user: {
          ...employee.user,
          role: effectiveRole,
          orgRole: employee.membership?.role ?? "EMPLOYEE",
        },
        notes: isAdmin ? employee.notes : undefined,
      });
    }

    return ok({
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      avatarUrl: employee.avatarUrl,
      department: employee.department,
      designation: employee.designation,
      defaultShift: employee.defaultShift,
      employmentStatus: employee.employmentStatus,
      isActive: employee.isActive,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = updateEmployeeSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.employeeProfile.findFirst({
      where: { id, organizationId: admin.organizationId, deletedAt: null },
      include: {
        membership: { select: { id: true, role: true } },
      },
    });
    if (!existing) return notFound("Employee not found");

    const targetOrgRole = parsed.data.role ? toOrganizationRole(parsed.data.role) : undefined;

    if (
      existing.userId === admin.userId &&
      targetOrgRole &&
      existing.membership &&
      targetOrgRole !== existing.membership.role
    ) {
      return forbidden("You cannot downgrade or alter your own organization role");
    }

    await assertTenantEntitiesBelongToOrg(admin.organizationId, {
      departmentId: parsed.data.departmentId,
      designationId: parsed.data.designationId,
      shiftId: parsed.data.defaultShiftId ?? undefined,
    });

    const updated = await prisma.$transaction(async (tx) => {
      if (targetOrgRole) {
        await tx.organizationMembership.updateMany({
          where: { userId: existing.userId, organizationId: admin.organizationId },
          data: { role: targetOrgRole },
        });
      }

      const profile = await tx.employeeProfile.update({
        where: { id },
        data: {
          fullName: parsed.data.fullName,
          phone: parsed.data.phone,
          avatarUrl: parsed.data.avatarUrl,
          departmentId: parsed.data.departmentId,
          designationId: parsed.data.designationId,
          defaultShiftId: parsed.data.defaultShiftId,
          employmentStatus: parsed.data.employmentStatus,
          notes: parsed.data.notes,
        },
        include: {
          user: { select: { id: true, email: true, isActive: true } },
          membership: { select: { role: true } },
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
          defaultShift: { select: { id: true, name: true, code: true, startTime: true, endTime: true } },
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
      action: "EMPLOYEE_UPDATED",
      entityType: "EmployeeProfile",
      entityId: id,
      beforeData: {
        fullName: existing.fullName,
        departmentId: existing.departmentId,
        designationId: existing.designationId,
        role: existing.membership?.role ?? "EMPLOYEE",
      },
      afterData: parsed.data,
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
    const admin = await requireAdmin(req);
    const { id } = await context.params;

    const existing = await prisma.employeeProfile.findFirst({
      where: { id, organizationId: admin.organizationId },
      include: {
        user: { select: { id: true, email: true, platformRole: true } },
        _count: {
          select: {
            attendances: true,
            workReports: true,
            leaveRequests: true,
            correctionRequests: true,
          },
        },
      },
    });

    if (!existing || existing.deletedAt) {
      return notFound("Employee not found");
    }

    if (existing.userId === admin.userId) {
      return forbidden("Administrators cannot delete their own active account");
    }

    const otherMembershipsCount = await prisma.organizationMembership.count({
      where: {
        userId: existing.userId,
        organizationId: { not: admin.organizationId },
      },
    });

    const hasHistory =
      existing._count.attendances > 0 ||
      existing._count.workReports > 0 ||
      existing._count.leaveRequests > 0 ||
      existing._count.correctionRequests > 0;

    const now = new Date();
    const todayDate = parseDateOnly(getLocalDateString(now));

    if (!hasHistory) {
      await prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: { userId: existing.userId, organizationId: admin.organizationId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.employeeProfile.delete({ where: { id } });
        await tx.organizationMembership.deleteMany({
          where: { userId: existing.userId, organizationId: admin.organizationId },
        });
        if (otherMembershipsCount === 0 && existing.user.platformRole !== "SUPER_ADMIN") {
          await tx.user.delete({ where: { id: existing.userId } });
        }
      });
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: { userId: existing.userId, organizationId: admin.organizationId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.organizationMembership.updateMany({
          where: { userId: existing.userId, organizationId: admin.organizationId },
          data: { isActive: false },
        });
        await tx.employeeProfile.update({
          where: { id },
          data: {
            isActive: false,
            deactivatedAt: now,
            deletedAt: now,
            employmentStatus: EmploymentStatus.TERMINATED,
          },
        });
        await tx.employeeRoster.deleteMany({
          where: { organizationId: admin.organizationId, employeeId: id, rosterDate: { gte: todayDate } },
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
      });
    }

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "EMPLOYEE_DELETED",
      entityType: "EmployeeProfile",
      entityId: id,
      beforeData: {
        employeeCode: existing.employeeCode,
        fullName: existing.fullName,
        email: existing.user.email,
      },
      afterData: { mode: hasHistory ? "soft" : "hard" },
      req,
    });

    return ok({
      deleted: true,
      id,
      mode: hasHistory ? "soft" : "hard",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
