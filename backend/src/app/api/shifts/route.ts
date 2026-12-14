import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, created, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";

const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;

const shiftSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(2).max(16).toUpperCase(),
  startTime: z.string().regex(hhmm),
  endTime: z.string().regex(hhmm),
  graceMinutes: z.coerce.number().int().min(0).max(180).default(15),
  lateThresholdMinutes: z.coerce.number().int().min(0).max(180).default(15),
  minimumWorkMinutes: z.coerce.number().int().min(60).max(960).default(480),
  isDefault: z.boolean().default(false),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const shifts = await prisma.shift.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { startTime: "asc" },
    });
    return ok(shifts);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = shiftSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const exists = await prisma.shift.findFirst({
      where: {
        organizationId: admin.organizationId,
        OR: [{ name: parsed.data.name }, { code: parsed.data.code }],
      },
    });
    if (exists) return conflict("Shift name or code already exists in this organization");

    const shift = await prisma.$transaction(async (tx) => {
      if (parsed.data.isDefault) {
        await tx.shift.updateMany({
          where: { organizationId: admin.organizationId },
          data: { isDefault: false },
        });
      }
      return tx.shift.create({
        data: {
          ...parsed.data,
          organizationId: admin.organizationId,
        },
      });
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "SHIFT_CREATED",
      entityType: "Shift",
      entityId: shift.id,
      afterData: shift,
      req,
    });
    return created(shift);
  } catch (err) {
    return handleApiError(err);
  }
}
