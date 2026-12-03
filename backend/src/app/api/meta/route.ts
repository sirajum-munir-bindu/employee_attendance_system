import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireAuth } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";

export async function GET(req: Request) {
  try {
    await requireAuth(req);
    const [departments, designations, shifts, policy] = await Promise.all([
      prisma.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      prisma.designation.findMany({ where: { isActive: true }, orderBy: [{ level: "desc" }, { title: "asc" }] }),
      prisma.shift.findMany({ where: { isActive: true }, orderBy: { startTime: "asc" } }),
      getActivePolicy(),
    ]);
    return ok({ departments, designations, shifts, policy });
  } catch (err) {
    return handleApiError(err);
  }
}
