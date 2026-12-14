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
import { assertTenantEntitiesBelongToOrg } from "@/lib/tenant";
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

    const existing = await prisma.employeeRoster.findFirst({
      where: { id, organizationId: admin.organizationId },
    });
    if (!existing) return notFound("Roster entry not found");

    if (parsed.data.shiftId) {
      await assertTenantEntitiesBelongToOrg(admin.organizationId, { shiftId: parsed.data.shiftId });
    }

    const nextDate = parsed.data.rosterDate
      ? parseDateOnly(parsed.data.rosterDate)
      : existing.rosterDate;
    const nextStart = parsed.data.startTime ?? existing.startTime;
    const nextEnd = parsed.data.endTime ?? existing.endTime;

    if (
      formatDateOnly(nextDate) !== formatDateOnly(existing.rosterDate) ||
      nextStart !== existing.startTime ||
      nextEnd !== existing.endTime
    ) {
      const clash = await prisma.employeeRoster.findUnique({
        where: {
          employeeId_rosterDate_startTime_endTime: {
            employeeId: existing.employeeId,
            rosterDate: nextDate,
            startTime: nextStart,
            endTime: nextEnd,
          },
        },
      });
      if (clash && clash.id !== id) {
        return conflict("A roster entry already exists for this employee on that date and slot");
      }
    }

    const updated = await prisma.employeeRoster.update({
      where: { id },
      data: {
        shiftId: parsed.data.shiftId,
        rosterDate: nextDate,
        startTime: nextStart,
        endTime: nextEnd,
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
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "ROSTER_UPDATED",
      entityType: "EmployeeRoster",
      entityId: id,
      beforeData: {
        shiftId: existing.shiftId,
        rosterDate: formatDateOnly(existing.rosterDate),
        startTime: existing.startTime,
        endTime: existing.endTime,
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
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get("scope");

    const existing = await prisma.employeeRoster.findFirst({
      where: { id, organizationId: admin.organizationId },
      include: {
        attendances: { select: { id: true, checkInAt: true } },
      },
    });
    if (!existing) return notFound("Roster entry not found");

    if (existing.attendances.some((a) => a.checkInAt !== null)) {
      return conflict("Cannot delete roster entry with recorded attendance check-in");
    }

    if (scope === "weekly") {
      const targetDow = existing.rosterDate.getUTCDay();
      const allSameSlot = await prisma.employeeRoster.findMany({
        where: {
          organizationId: admin.organizationId,
          employeeId: existing.employeeId,
          startTime: existing.startTime,
          endTime: existing.endTime,
        },
        include: {
          attendances: { select: { checkInAt: true } },
        },
      });
      const deletableIds = allSameSlot
        .filter(
          (r) =>
            r.rosterDate.getUTCDay() === targetDow &&
            !r.attendances.some((a) => a.checkInAt !== null),
        )
        .map((r) => r.id);

      await prisma.employeeRoster.deleteMany({
        where: { organizationId: admin.organizationId, id: { in: deletableIds } },
      });

      await writeAuditLog({
        organizationId: admin.organizationId,
        actorUserId: admin.userId,
        action: "ROSTER_DELETED_WEEKLY",
        entityType: "EmployeeRoster",
        entityId: id,
        beforeData: {
          employeeId: existing.employeeId,
          dayOfWeek: targetDow,
          startTime: existing.startTime,
          endTime: existing.endTime,
          deletedCount: deletableIds.length,
        },
        req,
      });

      return ok({ deleted: true, id, deletedCount: deletableIds.length });
    }

    await prisma.employeeRoster.delete({ where: { id } });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "ROSTER_DELETED",
      entityType: "EmployeeRoster",
      entityId: id,
      beforeData: {
        employeeId: existing.employeeId,
        rosterDate: formatDateOnly(existing.rosterDate),
        startTime: existing.startTime,
        endTime: existing.endTime,
      },
      req,
    });

    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
