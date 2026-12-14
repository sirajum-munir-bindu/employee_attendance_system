import { AttendanceStatus, RequestStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  badRequest,
  conflict,
  handleApiError,
  notFound,
  ok,
} from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { createNotification, writeAuditLog } from "@/lib/audit";
import {
  computeWorkDurationMinutes,
  evaluateCheckInLateness,
  getActivePolicy,
} from "@/lib/policy";
import { formatDateOnly } from "@/lib/timezone";
import { attendanceCorrectionReviewSchema } from "@/lib/validators";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = attendanceCorrectionReviewSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const requestRow = await prisma.attendanceCorrectionRequest.findFirst({
      where: { id, organizationId: admin.organizationId },
      include: {
        employee: {
          include: {
            defaultShift: true,
            user: { select: { id: true } },
          },
        },
      },
    });
    if (!requestRow) return notFound("Correction request not found");
    if (requestRow.status !== RequestStatus.PENDING) {
      return conflict("Correction request has already been reviewed");
    }

    const policy = await getActivePolicy(admin.organizationId);
    const dateIso = formatDateOnly(requestRow.requestedDate);
    const now = new Date();

    if (parsed.data.status === RequestStatus.REJECTED) {
      const rejected = await prisma.attendanceCorrectionRequest.update({
        where: { id },
        data: {
          status: RequestStatus.REJECTED,
          reviewedById: admin.userId,
          reviewedAt: now,
          reviewNote: parsed.data.reviewNote ?? null,
        },
      });

      await Promise.all([
        writeAuditLog({
          organizationId: admin.organizationId,
          actorUserId: admin.userId,
          action: "ATTENDANCE_CORRECTION_REJECTED",
          entityType: "AttendanceCorrectionRequest",
          entityId: id,
          beforeData: { status: RequestStatus.PENDING },
          afterData: { status: RequestStatus.REJECTED, reviewNote: parsed.data.reviewNote },
          req,
        }),
        createNotification({
          organizationId: admin.organizationId,
          userId: requestRow.employee.user.id,
          title: "Attendance Correction Rejected",
          body: `Your attendance correction for ${dateIso} was rejected.${parsed.data.reviewNote ? ` Note: ${parsed.data.reviewNote}` : ""}`,
          type: "ATTENDANCE_CORRECTION",
        }),
      ]);

      return ok({ ...rejected, requestedDate: dateIso });
    }

    // APPROVED: update or create attendance while strictly preserving original values
    const result = await prisma.$transaction(async (tx) => {
      const existingAtt = await tx.attendance.findUnique({
        where: {
          employeeId_attendanceDate: {
            employeeId: requestRow.employeeId,
            attendanceDate: requestRow.requestedDate,
          },
        },
      });

      const roster = await tx.employeeRoster.findFirst({
        where: {
          employeeId: requestRow.employeeId,
          rosterDate: requestRow.requestedDate,
        },
        orderBy: { startTime: "asc" },
        include: { shift: true },
      });

      const shift = roster?.shift ?? requestRow.employee.defaultShift;
      const scheduledStartTime =
        existingAtt?.scheduledStartTime ||
        roster?.customStartTime ||
        shift?.startTime ||
        policy.officeStartTime;
      const scheduledEndTime =
        existingAtt?.scheduledEndTime ||
        roster?.customEndTime ||
        shift?.endTime ||
        policy.officeEndTime;

      const finalCheckInAt =
        requestRow.requestedCheckInAt ?? existingAtt?.checkInAt ?? null;
      const finalCheckOutAt =
        requestRow.requestedCheckOutAt ?? existingAtt?.checkOutAt ?? null;

      if (finalCheckInAt && finalCheckOutAt && finalCheckOutAt <= finalCheckInAt) {
        throw new Error("Resulting check-out time cannot be earlier than check-in time");
      }

      const lateness = finalCheckInAt
        ? evaluateCheckInLateness({
            checkInAt: finalCheckInAt,
            attendanceIsoDate: dateIso,
            scheduledStartTime,
            graceMinutes: shift?.graceMinutes ?? policy.gracePeriodMinutes,
            lateThresholdMinutes: shift?.lateThresholdMinutes ?? policy.lateThresholdMinutes,
            timezone: policy.timezone,
          })
        : { isLate: false, lateMinutes: 0 };

      const duration = computeWorkDurationMinutes(finalCheckInAt, finalCheckOutAt);
      const nextStatus = finalCheckOutAt
        ? AttendanceStatus.CHECKED_OUT
        : finalCheckInAt
          ? lateness.isLate
            ? AttendanceStatus.LATE
            : AttendanceStatus.CHECKED_IN
          : existingAtt?.status ?? AttendanceStatus.NOT_CHECKED_IN;

      const attendance = existingAtt
        ? await tx.attendance.update({
            where: { id: existingAtt.id },
            data: {
              // Preserve the very first original values if not already preserved
              originalCheckInAt: existingAtt.hasCorrection
                ? existingAtt.originalCheckInAt
                : existingAtt.checkInAt,
              originalCheckOutAt: existingAtt.hasCorrection
                ? existingAtt.originalCheckOutAt
                : existingAtt.checkOutAt,
              originalStatus: existingAtt.hasCorrection
                ? existingAtt.originalStatus
                : existingAtt.status,
              hasCorrection: true,
              checkInAt: finalCheckInAt,
              checkOutAt: finalCheckOutAt,
              workDurationMinutes: duration,
              accumulatedSeconds: duration * 60,
              isOnHold: false,
              sessionStartedAt: finalCheckOutAt ? null : finalCheckInAt,
              isLate: lateness.isLate,
              lateMinutes: lateness.lateMinutes,
              status: nextStatus,
            },
          })
        : await tx.attendance.create({
            data: {
              organizationId: admin.organizationId,
              employeeId: requestRow.employeeId,
              shiftId: shift?.id ?? null,
              rosterId: roster?.id ?? null,
              attendanceDate: requestRow.requestedDate,
              scheduledStartTime,
              scheduledEndTime,
              checkInAt: finalCheckInAt,
              checkOutAt: finalCheckOutAt,
              workDurationMinutes: duration,
              accumulatedSeconds: duration * 60,
              isOnHold: false,
              sessionStartedAt: finalCheckOutAt ? null : finalCheckInAt,
              isLate: lateness.isLate,
              lateMinutes: lateness.lateMinutes,
              status: nextStatus,
              hasCorrection: true,
              originalStatus: AttendanceStatus.ABSENT,
            },
          });

      const updatedReq = await tx.attendanceCorrectionRequest.update({
        where: { id },
        data: {
          attendanceId: attendance.id,
          status: RequestStatus.APPROVED,
          reviewedById: admin.userId,
          reviewedAt: now,
          reviewNote: parsed.data.reviewNote ?? null,
        },
      });

      return { updatedReq, attendance, before: existingAtt };
    });

    await Promise.all([
      writeAuditLog({
        organizationId: admin.organizationId,
        actorUserId: admin.userId,
        action: "ATTENDANCE_CORRECTION_APPROVED",
        entityType: "AttendanceCorrectionRequest",
        entityId: id,
        beforeData: result.before
          ? {
              checkInAt: result.before.checkInAt,
              checkOutAt: result.before.checkOutAt,
              status: result.before.status,
            }
          : null,
        afterData: {
          attendanceId: result.attendance.id,
          checkInAt: result.attendance.checkInAt,
          checkOutAt: result.attendance.checkOutAt,
          status: result.attendance.status,
          reviewNote: parsed.data.reviewNote,
        },
        req,
      }),
      createNotification({
        organizationId: admin.organizationId,
        userId: requestRow.employee.user.id,
        title: "Attendance Correction Approved",
        body: `Your attendance correction for ${dateIso} has been approved.`,
        type: "ATTENDANCE_CORRECTION",
      }),
    ]);

    return ok({
      ...result.updatedReq,
      requestedDate: dateIso,
      attendance: {
        ...result.attendance,
        attendanceDate: dateIso,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes("earlier than check-in")) {
      return badRequest(err.message);
    }
    return handleApiError(err);
  }
}
