import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

const updateDesignationSchema = z.object({
  title: z.string().trim().min(2).max(100).optional(),
  level: z.coerce.number().int().min(1).max(20).optional(),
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
    const parsed = updateDesignationSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.designation.findFirst({
      where: { id, organizationId: admin.organizationId },
    });
    if (!existing) return notFound("Designation not found");

    if (parsed.data.title) {
      const clash = await prisma.designation.findFirst({
        where: {
          organizationId: admin.organizationId,
          id: { not: id },
          title: { equals: parsed.data.title, mode: "insensitive" },
        },
      });
      if (clash) return conflict("Another designation with this title already exists");
    }

    const updated = await prisma.designation.update({
      where: { id },
      data: parsed.data,
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "DESIGNATION_UPDATED",
      entityType: "Designation",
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
    const existing = await prisma.designation.findFirst({
      where: { id, organizationId: admin.organizationId },
    });
    if (!existing) return notFound("Designation not found");

    const activeCount = await prisma.employeeProfile.count({
      where: { designationId: id, organizationId: admin.organizationId, deletedAt: null },
    });
    if (activeCount > 0) {
      return conflict(`Cannot delete "${existing.title}" because ${activeCount} employee(s) use it.`);
    }

    await prisma.designation.delete({ where: { id } });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "DESIGNATION_DELETED",
      entityType: "Designation",
      entityId: id,
      beforeData: existing,
      req,
    });

    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
