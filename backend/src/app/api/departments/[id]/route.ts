import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

const updateDeptSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  code: z.string().trim().min(2).max(16).toUpperCase().optional(),
  description: z.string().trim().max(300).optional().nullable(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = updateDeptSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.department.findFirst({
      where: { id, organizationId: admin.organizationId },
    });
    if (!existing) return notFound("Department not found");

    if (parsed.data.name || parsed.data.code) {
      const clash = await prisma.department.findFirst({
        where: {
          organizationId: admin.organizationId,
          id: { not: id },
          OR: [
            ...(parsed.data.name ? [{ name: parsed.data.name }] : []),
            ...(parsed.data.code ? [{ code: parsed.data.code }] : []),
          ],
        },
      });
      if (clash) {
        return conflict("Another department with this name or code already exists");
      }
    }

    const updated = await prisma.department.update({
      where: { id },
      data: parsed.data,
      include: {
        _count: {
          select: {
            employees: { where: { organizationId: admin.organizationId, deletedAt: null } },
          },
        },
      },
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "DEPARTMENT_UPDATED",
      entityType: "Department",
      entityId: id,
      beforeData: existing,
      afterData: updated,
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

    const existing = await prisma.department.findFirst({
      where: { id, organizationId: admin.organizationId },
      include: {
        _count: {
          select: {
            employees: true,
          },
        },
      },
    });
    if (!existing) return notFound("Department not found");

    const activeCount = await prisma.employeeProfile.count({
      where: { departmentId: id, organizationId: admin.organizationId, deletedAt: null },
    });

    if (activeCount > 0) {
      return conflict(
        `Cannot delete "${existing.name}" because ${activeCount} active employee(s) are assigned to it. Reassign or delete those employees first.`,
      );
    }

    if (existing._count.employees > 0) {
      const archived = await prisma.department.update({
        where: { id },
        data: { isActive: false },
      });
      await writeAuditLog({
        organizationId: admin.organizationId,
        actorUserId: admin.userId,
        action: "DEPARTMENT_DEACTIVATED",
        entityType: "Department",
        entityId: id,
        beforeData: existing,
        afterData: archived,
        req,
      });
      return ok({ deleted: true, mode: "archived", id });
    }

    await prisma.department.delete({ where: { id } });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "DEPARTMENT_DELETED",
      entityType: "Department",
      entityId: id,
      beforeData: existing,
      req,
    });

    return ok({ deleted: true, mode: "hard", id });
  } catch (err) {
    return handleApiError(err);
  }
}
