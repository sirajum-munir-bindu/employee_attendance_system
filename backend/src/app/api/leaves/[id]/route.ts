import { AttendanceStatus, RequestStatus, RosterStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, handleApiError, notFound, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { createNotification, writeAuditLog } from "@/lib/audit";
import { addDaysIso, formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { leaveReviewSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = leaveReviewSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const leave = await prisma.leaveRequest.findFirst({
      where: { id, organizationId: admin.organizationId },
      include: {
        employee: { include: { defaultShift: true, user: { select: { id: true } } } },
      },
    });
    if (!leave) return notFound("Leave request not found");
    if (leave.status !== RequestStatus.PENDING) {
      return conflict("Leave request has already been reviewed");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const rev = await tx.leaveRequest.update({
        where: { id },
        data: {
          status: parsed.data.status,
          reviewedById: admin.userId,
          reviewedAt: new Date(),
          reviewNote: parsed.data.reviewNote ?? null,
        },
      });

      if (parsed.data.status === RequestStatus.APPROVED) {
        const startIso = formatDateOnly(leave.startDate);
        const endIso = formatDateOnly(leave.endDate);
        let cur = startIso;
        while (cur <= endIso) {
          const d = parseDateOnly(cur);
          await tx.employeeRoster.updateMany({
            where: {
              organizationId: admin.organizationId,
              employeeId: leave.employeeId,
              rosterDate: d,
            },
            data: { status: RosterStatus.ON_LEAVE },
          });
          await tx.attendance.upsert({
            where: {
              employeeId_attendanceDate: { employeeId: leave.employeeId, attendanceDate: d },
            },
            update: { status: AttendanceStatus.ON_LEAVE, remarks: `Leave: ${leave.leaveType}` },
            create: {
              organizationId: admin.organizationId,
              employeeId: leave.employeeId,
              attendanceDate: d,
              status: AttendanceStatus.ON_LEAVE,
              remarks: `Leave: ${leave.leaveType}`,
            },
          });
          cur = addDaysIso(cur, 1);
        }
      }

      return rev;
    });

    await Promise.all([
      writeAuditLog({
        organizationId: admin.organizationId,
        actorUserId: admin.userId,
        action: `LEAVE_${parsed.data.status}`,
        entityType: "LeaveRequest",
        entityId: id,
        afterData: parsed.data,
        req,
      }),
      createNotification({
        organizationId: admin.organizationId,
        userId: leave.employee.user.id,
        title: `Leave Request ${parsed.data.status === "APPROVED" ? "Approved" : "Rejected"}`,
        body: `Your ${leave.leaveType.toLowerCase()} leave from ${formatDateOnly(leave.startDate)} to ${formatDateOnly(leave.endDate)} was ${parsed.data.status.toLowerCase()}.`,
        type: "LEAVE",
      }),
    ]);

    return ok({
      ...updated,
      startDate: formatDateOnly(updated.startDate),
      endDate: formatDateOnly(updated.endDate),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
