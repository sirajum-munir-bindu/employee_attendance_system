import { Prisma, RequestStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  badRequest,
  created,
  handleApiError,
  ok,
  parsePagination,
} from "@/lib/api-response";
import { isAdminRole, requireAuth, requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { buildExcelResponse } from "@/lib/export-utils";
import { getActivePolicy } from "@/lib/policy";
import {
  formatDateOnly,
  formatLocalTime,
  getLocalDateString,
  localDateTimeToUtc,
  parseDateOnly,
} from "@/lib/timezone";
import { attendanceCorrectionCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const policy = await getActivePolicy(ctx.organizationId);
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const { page, limit, skip } = parsePagination(searchParams, 20, 100);
    const statusParam = searchParams.get("status");

    const where: Prisma.AttendanceCorrectionRequestWhereInput = {
      organizationId: ctx.organizationId,
    };
    if (!isAdminRole(ctx.orgRole)) {
      if (!ctx.employeeId) return ok([], { page: 1, limit, total: 0, totalPages: 1 });
      where.employeeId = ctx.employeeId;
    }
    if (statusParam && statusParam in RequestStatus) {
      where.status = statusParam as RequestStatus;
    }

    if (format === "xlsx" && isAdminRole(ctx.role)) {
      const rows = await prisma.attendanceCorrectionRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 5000,
        include: {
          employee: {
            select: {
              employeeCode: true,
              fullName: true,
              department: { select: { name: true } },
            },
          },
          reviewedBy: { select: { email: true } },
        },
      });
      return buildExcelResponse(
        [
          {
            name: "Correction Requests",
            columns: [
              { header: "Requested Date", key: "requestedDate" },
              { header: "Employee ID", key: "employeeCode" },
              { header: "Employee Name", key: "fullName" },
              { header: "Department", key: "department" },
              { header: "Type", key: "type" },
              { header: "Original Check In", key: "origIn" },
              { header: "Original Check Out", key: "origOut" },
              { header: "Requested Check In", key: "reqIn" },
              { header: "Requested Check Out", key: "reqOut" },
              { header: "Reason", key: "reason" },
              { header: "Status", key: "status" },
              { header: "Reviewed By", key: "reviewedBy" },
              { header: "Review Note", key: "reviewNote" },
            ],
            rows: rows.map((c) => ({
              requestedDate: formatDateOnly(c.requestedDate),
              employeeCode: c.employee.employeeCode,
              fullName: c.employee.fullName,
              department: c.employee.department.name,
              type: c.correctionType,
              origIn: formatLocalTime(c.originalCheckInAt, policy.timezone) ?? "",
              origOut: formatLocalTime(c.originalCheckOutAt, policy.timezone) ?? "",
              reqIn: formatLocalTime(c.requestedCheckInAt, policy.timezone) ?? "",
              reqOut: formatLocalTime(c.requestedCheckOutAt, policy.timezone) ?? "",
              reason: c.reason,
              status: c.status,
              reviewedBy: c.reviewedBy?.email ?? "",
              reviewNote: c.reviewNote ?? "",
            })),
          },
        ],
        "attendance-corrections.xlsx",
      );
    }

    const [total, items] = await Promise.all([
      prisma.attendanceCorrectionRequest.count({ where }),
      prisma.attendanceCorrectionRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              department: { select: { name: true } },
            },
          },
          reviewedBy: { select: { id: true, email: true } },
        },
      }),
    ]);

    return ok(
      items.map((c) => ({
        ...c,
        requestedDate: formatDateOnly(c.requestedDate),
        requestedCheckInLocalTime: formatLocalTime(c.requestedCheckInAt, policy.timezone),
        requestedCheckOutLocalTime: formatLocalTime(c.requestedCheckOutAt, policy.timezone),
        originalCheckInLocalTime: formatLocalTime(c.originalCheckInAt, policy.timezone),
        originalCheckOutLocalTime: formatLocalTime(c.originalCheckOutAt, policy.timezone),
      })),
      { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = attendanceCorrectionCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const data = parsed.data;
    const policy = await getActivePolicy(ctx.organizationId);
    const todayIso = getLocalDateString(new Date(), policy.timezone);
    if (data.requestedDate > todayIso) {
      return badRequest("Cannot submit an attendance correction for a future date");
    }

    const requestedDateObj = parseDateOnly(data.requestedDate);
    const todayDateObj = parseDateOnly(todayIso);
    const daysBack = Math.round(
      (todayDateObj.getTime() - requestedDateObj.getTime()) / (24 * 60 * 60 * 1000),
    );
    if (daysBack > policy.correctionMaxDaysBack) {
      return badRequest(
        `Correction requests can only be submitted within ${policy.correctionMaxDaysBack} days`,
      );
    }

    if (
      (data.correctionType === "CHECK_IN" || data.correctionType === "BOTH") &&
      !data.requestedCheckInTime
    ) {
      return badRequest("requestedCheckInTime is required for this correction type");
    }
    if (
      (data.correctionType === "CHECK_OUT" || data.correctionType === "BOTH") &&
      !data.requestedCheckOutTime
    ) {
      return badRequest("requestedCheckOutTime is required for this correction type");
    }

    const requestedCheckInAt = data.requestedCheckInTime
      ? localDateTimeToUtc(data.requestedDate, data.requestedCheckInTime, policy.timezone)
      : null;
    const requestedCheckOutAt = data.requestedCheckOutTime
      ? localDateTimeToUtc(data.requestedDate, data.requestedCheckOutTime, policy.timezone)
      : null;

    if (requestedCheckInAt && requestedCheckOutAt && requestedCheckOutAt <= requestedCheckInAt) {
      return badRequest("Requested check-out time must be after check-in time");
    }

    const existingAttendance = await prisma.attendance.findUnique({
      where: {
        employeeId_attendanceDate: {
          employeeId: ctx.employeeId,
          attendanceDate: requestedDateObj,
        },
      },
    });

    const correction = await prisma.attendanceCorrectionRequest.create({
      data: {
        organizationId: ctx.organizationId,
        attendanceId: existingAttendance?.id ?? null,
        employeeId: ctx.employeeId,
        requestedDate: requestedDateObj,
        correctionType: data.correctionType,
        requestedCheckInAt,
        requestedCheckOutAt,
        originalCheckInAt: existingAttendance?.checkInAt ?? null,
        originalCheckOutAt: existingAttendance?.checkOutAt ?? null,
        originalStatus: existingAttendance?.status ?? null,
        reason: data.reason,
        supportingNote: data.supportingNote ?? null,
        status: RequestStatus.PENDING,
      },
    });

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "ATTENDANCE_CORRECTION_REQUESTED",
      entityType: "AttendanceCorrectionRequest",
      entityId: correction.id,
      afterData: {
        requestedDate: data.requestedDate,
        correctionType: data.correctionType,
        reason: data.reason,
      },
      req,
    });

    return created({
      ...correction,
      requestedDate: formatDateOnly(correction.requestedDate),
      requestedCheckInLocalTime: formatLocalTime(correction.requestedCheckInAt, policy.timezone),
      requestedCheckOutLocalTime: formatLocalTime(correction.requestedCheckOutAt, policy.timezone),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
