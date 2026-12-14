import { NextResponse } from "next/server";
import { OrganizationRole, PlatformRole, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, notFound, ok } from "@/lib/api-response";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  getAccessTokenTtlSeconds,
  getRefreshTokenTtlDays,
  hashPassword,
  issueSessionTokens,
  requireSuperAdmin,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getOrganizationSubscriptionSummary } from "@/lib/tenant";
import { updateOrganizationSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireSuperAdmin(req);
    const { id } = await context.params;

    const org = await prisma.organization.findUnique({
      where: { id },
      include: {
        subscriptions: {
          orderBy: { createdAt: "desc" },
          include: { plan: true },
        },
        memberships: {
          orderBy: [{ role: "asc" }, { createdAt: "asc" }],
          include: {
            user: { select: { id: true, email: true, isActive: true, lastLoginAt: true } },
            employeeProfile: {
              select: {
                id: true,
                employeeCode: true,
                fullName: true,
                isActive: true,
                department: { select: { name: true } },
                designation: { select: { title: true } },
              },
            },
          },
        },
        _count: {
          select: {
            employees: { where: { deletedAt: null } },
            departments: true,
            attendances: true,
            workReports: true,
          },
        },
      },
    });

    if (!org) return notFound("Organization not found");

    const subscriptionSummary = await getOrganizationSubscriptionSummary(org.id);

    return ok({
      organization: org,
      subscriptionSummary,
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
    const superAdmin = await requireSuperAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = updateOrganizationSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.organization.findUnique({ where: { id } });
    if (!existing) return notFound("Organization not found");

    const { assignAdmin, ...orgFields } = parsed.data;

    if (assignAdmin) {
      const existingUser = await prisma.user.findUnique({
        where: { email: assignAdmin.email },
      });
      if (!existingUser && !assignAdmin.password) {
        return badRequest("Password is required when creating a new organization administrator");
      }
      const passwordHash = !existingUser && assignAdmin.password
        ? await hashPassword(assignAdmin.password)
        : null;

      await prisma.$transaction(async (tx) => {
        const user = existingUser
          ? existingUser
          : await tx.user.create({
              data: {
                email: assignAdmin.email,
                passwordHash: passwordHash!,
                role: "ADMIN",
                isActive: true,
              },
            });

        const mem = await tx.organizationMembership.upsert({
          where: {
            userId_organizationId: { userId: user.id, organizationId: id },
          },
          update: {
            role: assignAdmin.role ?? OrganizationRole.ORG_ADMIN,
            isActive: true,
          },
          create: {
            organizationId: id,
            userId: user.id,
            role: assignAdmin.role ?? OrganizationRole.ORG_ADMIN,
            isActive: true,
            isDefault: !existingUser,
          },
        });

        const existingEmp = await tx.employeeProfile.findUnique({
          where: { organizationId_userId: { organizationId: id, userId: user.id } },
        });
        if (!existingEmp) {
          const [dept, desig, shift] = await Promise.all([
            tx.department.findFirst({ where: { organizationId: id }, orderBy: { createdAt: "asc" } }),
            tx.designation.findFirst({ where: { organizationId: id }, orderBy: { level: "desc" } }),
            tx.shift.findFirst({ where: { organizationId: id }, orderBy: { isDefault: "desc" } }),
          ]);
          if (dept && desig) {
            const count = await tx.employeeProfile.count({ where: { organizationId: id } });
            await tx.employeeProfile.create({
              data: {
                organizationId: id,
                membershipId: mem.id,
                userId: user.id,
                employeeCode: `ADM-${1001 + count}`,
                fullName: assignAdmin.fullName || assignAdmin.email.split("@")[0],
                departmentId: dept.id,
                designationId: desig.id,
                defaultShiftId: shift?.id ?? null,
                joinDate: new Date(),
                isActive: true,
              },
            });
          }
        }
      });
    }

    const updated = await prisma.organization.update({
      where: { id },
      data: {
        name: orgFields.name,
        logoUrl: orgFields.logoUrl === "" ? null : orgFields.logoUrl,
        email: orgFields.email === "" ? null : orgFields.email,
        phone: orgFields.phone,
        address: orgFields.address,
        industry: orgFields.industry,
        status: orgFields.status,
      } satisfies Prisma.OrganizationUpdateInput,
    });

    await writeAuditLog({
      organizationId: id,
      actorUserId: superAdmin.userId,
      action:
        orgFields.status && orgFields.status !== existing.status
          ? `ORGANIZATION_STATUS_${orgFields.status}`
          : assignAdmin
            ? "ORGANIZATION_ADMIN_ASSIGNED"
            : "ORGANIZATION_UPDATED",
      entityType: "Organization",
      entityId: id,
      beforeData: { status: existing.status, name: existing.name },
      afterData: { status: updated.status, name: updated.name, assignAdminEmail: assignAdmin?.email },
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

    const existing = await prisma.organization.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            employees: true,
            departments: true,
            attendances: true,
            workReports: true,
          },
        },
      },
    });
    if (!existing) return notFound("Organization not found");

    await prisma.$transaction(async (tx) => {
      const memberships = await tx.organizationMembership.findMany({
        where: { organizationId: id },
        select: { userId: true },
      });
      const candidateUserIds = Array.from(
        new Set(
          memberships
            .map((m) => m.userId)
            .filter((uid) => uid !== superAdmin.userId),
        ),
      );

      // Delete organization-scoped records in strict topological order (leaves -> parents)
      await tx.meetingAttendee.deleteMany({ where: { organizationId: id } });
      await tx.meeting.deleteMany({ where: { organizationId: id } });
      await tx.workActivity.deleteMany({ where: { organizationId: id } });
      await tx.workReport.deleteMany({ where: { organizationId: id } });
      await tx.attendanceCorrectionRequest.deleteMany({ where: { organizationId: id } });
      await tx.attendance.deleteMany({ where: { organizationId: id } });
      await tx.employeeRoster.deleteMany({ where: { organizationId: id } });
      await tx.leaveRequest.deleteMany({ where: { organizationId: id } });
      await tx.notice.deleteMany({ where: { organizationId: id } });
      await tx.uiActionButton.deleteMany({ where: { organizationId: id } });
      await tx.notification.deleteMany({ where: { organizationId: id } });
      await tx.holiday.deleteMany({ where: { organizationId: id } });
      await tx.attendancePolicy.deleteMany({ where: { organizationId: id } });
      await tx.employeeProfile.deleteMany({ where: { organizationId: id } });
      await tx.department.deleteMany({ where: { organizationId: id } });
      await tx.designation.deleteMany({ where: { organizationId: id } });
      await tx.shift.deleteMany({ where: { organizationId: id } });
      await tx.organizationSubscription.deleteMany({ where: { organizationId: id } });
      await tx.refreshToken.deleteMany({ where: { organizationId: id } });
      await tx.organizationMembership.deleteMany({ where: { organizationId: id } });
      await tx.auditLog.updateMany({
        where: { organizationId: id },
        data: { organizationId: null },
      });
      await tx.organization.delete({ where: { id } });

      // Remove non-Super-Admin user accounts that belonged solely to this organization
      if (candidateUserIds.length > 0) {
        await tx.user.deleteMany({
          where: {
            id: { in: candidateUserIds },
            platformRole: { not: PlatformRole.SUPER_ADMIN },
            memberships: { none: {} },
            employeeProfiles: { none: {} },
            reviewedCorrections: { none: {} },
            reviewedLeaves: { none: {} },
            unlockedReports: { none: {} },
          },
        });
      }
    });

    await writeAuditLog({
      organizationId: null,
      actorUserId: superAdmin.userId,
      action: "ORGANIZATION_DELETED",
      entityType: "Organization",
      entityId: id,
      beforeData: {
        code: existing.code,
        name: existing.name,
        status: existing.status,
        counts: existing._count,
      },
      req,
    });

    const response = NextResponse.json({
      success: true,
      data: {
        id: existing.id,
        code: existing.code,
        name: existing.name,
      },
    });

    // Re-issue clean Super Admin session cookies if their current session pointed to the deleted org
    if (superAdmin.organizationId === id) {
      const fallbackMembership = await prisma.organizationMembership.findFirst({
        where: { userId: superAdmin.userId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        include: {
          employeeProfile: { select: { id: true, isActive: true, deletedAt: true } },
        },
      });
      const fallbackEmpId =
        fallbackMembership?.employeeProfile &&
        !fallbackMembership.employeeProfile.deletedAt &&
        fallbackMembership.employeeProfile.isActive
          ? fallbackMembership.employeeProfile.id
          : null;

      const tokens = await issueSessionTokens(
        {
          userId: superAdmin.userId,
          email: superAdmin.email,
          platformRole: PlatformRole.SUPER_ADMIN,
          organizationId: fallbackMembership?.organizationId ?? null,
          membershipId: fallbackMembership?.id ?? null,
          orgRole: fallbackMembership?.role ?? null,
          employeeId: fallbackEmpId,
        },
        "Super Admin Post-Delete Context Reset",
      );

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
    }

    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
