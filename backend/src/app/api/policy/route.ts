import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getActivePolicy } from "@/lib/policy";
import { policyUpdateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const policy = await getActivePolicy(ctx.organizationId);
    return ok(policy);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = policyUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const current = await getActivePolicy(admin.organizationId);
    const updated = await prisma.attendancePolicy.update({
      where: { id: current.id },
      data: parsed.data,
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "ATTENDANCE_POLICY_UPDATED",
      entityType: "AttendancePolicy",
      entityId: current.id,
      beforeData: current,
      afterData: updated,
      req,
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
