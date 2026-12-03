import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, created, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

const desigSchema = z.object({
  title: z.string().trim().min(2).max(100),
  level: z.coerce.number().int().min(1).max(20).default(1),
});

export async function GET(req: Request) {
  try {
    await requireAuth(req);
    const designations = await prisma.designation.findMany({ orderBy: [{ level: "desc" }, { title: "asc" }] });
    return ok(designations);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = desigSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const exists = await prisma.designation.findUnique({ where: { title: parsed.data.title } });
    if (exists) return conflict("Designation already exists");

    const desig = await prisma.designation.create({ data: parsed.data });
    await writeAuditLog({
      actorUserId: admin.userId,
      action: "DESIGNATION_CREATED",
      entityType: "Designation",
      entityId: desig.id,
      afterData: desig,
      req,
    });
    return created(desig);
  } catch (err) {
    return handleApiError(err);
  }
}
