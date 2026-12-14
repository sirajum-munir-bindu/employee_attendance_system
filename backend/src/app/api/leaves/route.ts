import { Prisma, RequestStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, created, handleApiError, ok, parsePagination } from "@/lib/api-response";
import { isAdminRole, requireAuth, requireEmployeeAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { buildExcelResponse } from "@/lib/export-utils";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { leaveCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const isAdmin = isAdminRole(ctx.orgRole);
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const { page, limit, skip } = parsePagination(searchParams, 20, 100);
    const statusParam = searchParams.get("status");

    const where: Prisma.LeaveRequestWhereInput = {
      organizationId: ctx.organizationId,
    };
    if (!isAdmin || searchParams.get("mine") === "true") {
      if (!ctx.employeeId) return ok([], { page: 1, limit, total: 0, totalPages: 1 });
      where.employeeId = ctx.employeeId;
    }
    if (statusParam && statusParam in RequestStatus) {
      where.status = statusParam as RequestStatus;
    }

    if (format === "xlsx" && isAdmin) {
      const rows = await prisma.leaveRequest.findMany({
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
        },
      });
      return buildExcelResponse(
        [
          {
            name: "Leave Requests",
            columns: [
              { header: "Employee ID", key: "employeeCode" },
              { header: "Employee Name", key: "fullName" },
              { header: "Department", key: "department" },
              { header: "Leave Type", key: "leaveType" },
              { header: "Start Date", key: "startDate" },
              { header: "End Date", key: "endDate" },
              { header: "Reason", key: "reason" },
              { header: "Status", key: "status" },
              { header: "Review Note", key: "reviewNote" },
            ],
            rows: rows.map((l) => ({
              employeeCode: l.employee.employeeCode,
              fullName: l.employee.fullName,
              department: l.employee.department.name,
              leaveType: l.leaveType,
              startDate: formatDateOnly(l.startDate),
              endDate: formatDateOnly(l.endDate),
              reason: l.reason,
              status: l.status,
              reviewNote: l.reviewNote ?? "",
            })),
          },
        ],
        "leave-requests.xlsx",
      );
    }

    const [total, items] = await Promise.all([
      prisma.leaveRequest.count({ where }),
      prisma.leaveRequest.findMany({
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
        },
      }),
    ]);

    return ok(
      items.map((l) => ({
        ...l,
        startDate: formatDateOnly(l.startDate),
        endDate: formatDateOnly(l.endDate),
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
    const parsed = leaveCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    if (parsed.data.endDate < parsed.data.startDate) {
      return badRequest("End date cannot be earlier than start date");
    }

    const leave = await prisma.leaveRequest.create({
      data: {
        organizationId: ctx.organizationId,
        employeeId: ctx.employeeId,
        leaveType: parsed.data.leaveType,
        startDate: parseDateOnly(parsed.data.startDate),
        endDate: parseDateOnly(parsed.data.endDate),
        reason: parsed.data.reason,
        status: RequestStatus.PENDING,
      },
    });

    await writeAuditLog({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "LEAVE_REQUESTED",
      entityType: "LeaveRequest",
      entityId: leave.id,
      afterData: parsed.data,
      req,
    });

    return created({
      ...leave,
      startDate: formatDateOnly(leave.startDate),
      endDate: formatDateOnly(leave.endDate),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
