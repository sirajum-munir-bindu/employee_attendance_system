import { prisma } from "@/lib/prisma";
import { badRequest, conflict, created, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { designationCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const designations = await prisma.designation.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: [{ level: "desc" }, { title: "asc" }],
      include: {
        _count: {
          select: {
            employees: { where: { organizationId: ctx.organizationId, deletedAt: null } },
          },
        },
      },
    });
    return ok(designations);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = designationCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const exists = await prisma.designation.findFirst({
      where: {
        organizationId: admin.organizationId,
        title: { equals: parsed.data.title, mode: "insensitive" },
      },
    });
    if (exists) {
      return conflict("Designation already exists in this organization");
    }

    const designation = await prisma.designation.create({
      data: {
        organizationId: admin.organizationId,
        title: parsed.data.title,
        level: parsed.data.level,
      },
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "DESIGNATION_CREATED",
      entityType: "Designation",
      entityId: designation.id,
      afterData: designation,
      req,
    });

    return created(designation);
  } catch (err) {
    return handleApiError(err);
  }
}
