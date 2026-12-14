import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { assertTenantEntitiesBelongToOrg } from "@/lib/tenant";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { meetingUpdateSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = meetingUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const existing = await prisma.meeting.findFirst({
      where: { id, organizationId: admin.organizationId },
    });
    if (!existing) return notFound("Meeting record not found");

    if (parsed.data.employeeIds) {
      await assertTenantEntitiesBelongToOrg(admin.organizationId, {
        employeeIds: parsed.data.employeeIds,
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.data.employeeIds) {
        const uniqueEmployeeIds = Array.from(new Set(parsed.data.employeeIds));
        await tx.meetingAttendee.deleteMany({
          where: { meetingId: id, organizationId: admin.organizationId },
        });
        await tx.meetingAttendee.createMany({
          data: uniqueEmployeeIds.map((employeeId) => ({
            organizationId: admin.organizationId,
            meetingId: id,
            employeeId,
          })),
        });
      }

      return tx.meeting.update({
        where: { id },
        data: {
          ...(parsed.data.meetingDate
            ? { meetingDate: parseDateOnly(parsed.data.meetingDate) }
            : {}),
          ...(parsed.data.title !== undefined
            ? { title: parsed.data.title || "Team Meeting" }
            : {}),
          ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes ?? null } : {}),
        },
        include: {
          attendees: {
            orderBy: { employee: { fullName: "asc" } },
            include: {
              employee: {
                select: {
                  id: true,
                  employeeCode: true,
                  fullName: true,
                  department: { select: { name: true } },
                  designation: { select: { title: true } },
                },
              },
            },
          },
        },
      });
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "MEETING_ATTENDANCE_UPDATED",
      entityType: "Meeting",
      entityId: id,
      afterData: parsed.data,
      req,
    });

    return ok({
      ...updated,
      meetingDate: formatDateOnly(updated.meetingDate),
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
    const existing = await prisma.meeting.findFirst({
      where: { id, organizationId: admin.organizationId },
    });
    if (!existing) return notFound("Meeting record not found");

    await prisma.meeting.delete({ where: { id } });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "MEETING_ATTENDANCE_DELETED",
      entityType: "Meeting",
      entityId: id,
      beforeData: {
        title: existing.title,
        meetingDate: formatDateOnly(existing.meetingDate),
      },
      req,
    });

    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
