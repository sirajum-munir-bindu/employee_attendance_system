import { prisma } from "@/lib/prisma";
import {
  badRequest,
  conflict,
  handleApiError,
  notFound,
  ok,
} from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { updateRosterSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = updateRosterSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.employeeRoster.findUnique({ where: { id } });
    if (!existing) return notFound("Roster entry not found");

    const nextDate = parsed.data.rosterDate
      ? parseDateOnly(parsed.data.rosterDate)
      : existing.rosterDate;

    if (parsed.data.rosterDate && formatDateOnly(nextDate) !== formatDateOnly(existing.rosterDate)) {
      const clash = await prisma.employeeRoster.findUnique({
        where: {
          employeeId_rosterDate: {
            employeeId: existing.employeeId,
            rosterDate: nextDate,
          },
        },
      });
      if (clash) {
        return conflict("A roster entry already exists for this employee on that date");
      }
    }

    const updated = await prisma.employeeRoster.update({
      where: { id },
      data: {
        shiftId: parsed.data.shiftId,
        rosterDate: nextDate,
        customStartTime: parsed.data.customStartTime,
        customEndTime: parsed.data.customEndTime,
        status: parsed.data.status,
        notes: parsed.data.notes,
      },
      include: {
        shift: true,
        employee: { select: { id: true, employeeCode: true, fullName: true } },
      },
    });

    await writeAuditLog({
      actorUserId: admin.userId,
      action: "ROSTER_UPDATED",
      entityType: "EmployeeRoster",
      entityId: id,
      beforeData: {
        shiftId: existing.shiftId,
        rosterDate: formatDateOnly(existing.rosterDate),
        status: existing.status,
      },
      afterData: parsed.data,
      req,
    });

    return ok({
      ...updated,
      rosterDate: formatDateOnly(updated.rosterDate),
    });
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

    const existing = await prisma.employeeRoster.findUnique({
      where: { id },
      include: {
        attendances: { select: { id: true, checkInAt: true } },
      },
    });
    if (!existing) return notFound("Roster entry not found");

    if (existing.attendances.some((a) => a.checkInAt !== null)) {
      return conflict("Cannot delete roster entry with recorded attendance check-in");
    }

    await prisma.employeeRoster.delete({ where: { id } });

    await writeAuditLog({
      actorUserId: admin.userId,
      action: "ROSTER_DELETED",
      entityType: "EmployeeRoster",
      entityId: id,
      beforeData: {
        employeeId: existing.employeeId,
        rosterDate: formatDateOnly(existing.rosterDate),
      },
      req,
    });

    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
