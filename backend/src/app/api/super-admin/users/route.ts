import { PlatformRole, Prisma, UserRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  badRequest,
  conflict,
  created,
  forbidden,
  handleApiError,
  notFound,
  ok,
  parsePagination,
} from "@/lib/api-response";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { superAdminCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    await requireSuperAdmin(req);
    const { searchParams } = new URL(req.url);
    const { page, limit, skip } = parsePagination(searchParams, 30, 100);
    const search = searchParams.get("search")?.trim();
    const organizationId = searchParams.get("organizationId")?.trim();
    const platformRoleParam = searchParams.get("platformRole")?.trim();

    const where: Prisma.UserWhereInput = {};
    if (platformRoleParam && platformRoleParam in PlatformRole) {
      where.platformRole = platformRoleParam as PlatformRole;
    }
    if (search) {
      where.OR = [
        { email: { contains: search, mode: "insensitive" } },
        { employeeProfiles: { some: { fullName: { contains: search, mode: "insensitive" } } } },
      ];
    }
    if (organizationId) {
      where.memberships = { some: { organizationId } };
    }

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          email: true,
          platformRole: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
          memberships: {
            include: {
              organization: { select: { id: true, code: true, name: true, status: true } },
              employeeProfile: { select: { id: true, employeeCode: true, fullName: true } },
            },
          },
        },
      }),
    ]);

    return ok(users, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const patchUserSchema = z.object({
  userId: z.string().min(1),
  isActive: z.boolean().optional(),
  platformRole: z.nativeEnum(PlatformRole).optional(),
});

export async function PATCH(req: Request) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = patchUserSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    if (parsed.data.userId === superAdmin.userId) {
      if (parsed.data.isActive === false || parsed.data.platformRole === PlatformRole.USER) {
        return forbidden("You cannot deactivate or downgrade your own Super Admin account");
      }
    }

    const existing = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
    if (!existing) return notFound("User not found");

    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: {
        isActive: parsed.data.isActive,
        deactivatedAt: parsed.data.isActive === false ? new Date() : parsed.data.isActive === true ? null : undefined,
        platformRole: parsed.data.platformRole,
      },
      select: {
        id: true,
        email: true,
        platformRole: true,
        isActive: true,
      },
    });

    await writeAuditLog({
      organizationId: null,
      actorUserId: superAdmin.userId,
      action: "PLATFORM_USER_UPDATED",
      entityType: "User",
      entityId: updated.id,
      beforeData: { isActive: existing.isActive, platformRole: existing.platformRole },
      afterData: updated,
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const superAdmin = await requireSuperAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = superAdminCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true, platformRole: true },
    });
    if (existing) {
      if (existing.platformRole === PlatformRole.SUPER_ADMIN) {
        return conflict("A Super Admin account with this email already exists");
      }
      return conflict(
        "A user account with this email already exists. Promote or edit it in Platform Users.",
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const newAdmin = await prisma.user.create({
      data: {
        email: parsed.data.email,
        passwordHash,
        platformRole: PlatformRole.SUPER_ADMIN,
        role: UserRole.ADMIN,
        isActive: parsed.data.isActive,
      },
      select: {
        id: true,
        email: true,
        platformRole: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    await writeAuditLog({
      organizationId: null,
      actorUserId: superAdmin.userId,
      action: "SUPER_ADMIN_CREATED",
      entityType: "User",
      entityId: newAdmin.id,
      afterData: {
        email: newAdmin.email,
        platformRole: newAdmin.platformRole,
        isActive: newAdmin.isActive,
      },
      req,
    });

    return created(newAdmin);
  } catch (err) {
    return handleApiError(err);
  }
}
