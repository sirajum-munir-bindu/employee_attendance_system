import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, created, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

const deptSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(2).max(16).toUpperCase(),
  description: z.string().trim().max(300).optional().nullable(),
});

export async function GET(req: Request) {
  try {
    await requireAuth(req);
    const departments = await prisma.department.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: {
            employees: { where: { deletedAt: null } },
          },
        },
      },
    });
    return ok(departments);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = deptSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const exists = await prisma.department.findFirst({
      where: { OR: [{ name: parsed.data.name }, { code: parsed.data.code }] },
    });
    if (exists) {
      return conflict("Department name or code already exists");
    }

    const dept = await prisma.department.create({ data: parsed.data });
    await writeAuditLog({
      actorUserId: admin.userId,
      action: "DEPARTMENT_CREATED",
      entityType: "Department",
      entityId: dept.id,
      afterData: dept,
      req,
    });
    return created(dept);
  } catch (err) {
    return handleApiError(err);
  }
}
