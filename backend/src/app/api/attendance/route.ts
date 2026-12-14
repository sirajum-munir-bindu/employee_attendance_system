import { AttendanceStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, ok, parsePagination } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { computeLiveWorkSeconds } from "@/lib/attendance-timer";
import { buildCsvResponse, buildExcelResponse } from "@/lib/export-utils";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, formatLocalTime, parseDateOnly } from "@/lib/timezone";

export async function GET(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const orgId = admin.organizationId;
    const policy = await getActivePolicy(orgId);
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const dateParam = searchParams.get("date");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const departmentId = searchParams.get("departmentId")?.trim();
    const employeeId = searchParams.get("employeeId")?.trim();
    const statusParam = searchParams.get("status")?.trim();
    const search = searchParams.get("search")?.trim();

    const where: Prisma.AttendanceWhereInput = {
      organizationId: orgId,
    };
    if (dateParam) {
      where.attendanceDate = parseDateOnly(dateParam);
    } else if (fromParam || toParam) {
      where.attendanceDate = {
        ...(fromParam ? { gte: parseDateOnly(fromParam) } : {}),
        ...(toParam ? { lte: parseDateOnly(toParam) } : {}),
      };
    }
    if (employeeId) where.employeeId = employeeId;
    if (statusParam === "ON_HOLD") {
      where.isOnHold = true;
      where.checkOutAt = null;
    } else if (statusParam && statusParam in AttendanceStatus) {
      where.status = statusParam as AttendanceStatus;
    }
    if (departmentId || search) {
      where.employee = {
        ...(departmentId ? { departmentId } : {}),
        ...(search
          ? {
              OR: [
                { fullName: { contains: search, mode: "insensitive" } },
                { employeeCode: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      };
    }

    if (format === "xlsx" || format === "csv") {
      const rows = await prisma.attendance.findMany({
        where,
        orderBy: [{ attendanceDate: "desc" }, { employee: { employeeCode: "asc" } }],
        take: 5000,
        include: {
          employee: {
            select: {
              employeeCode: true,
              fullName: true,
              department: { select: { name: true } },
              designation: { select: { title: true } },
            },
          },
          shift: { select: { name: true } },
        },
      });

      const now = new Date();
      const mapped = rows.map((r) => {
        const liveMinutes = r.checkOutAt
          ? r.workDurationMinutes
          : Math.floor(computeLiveWorkSeconds(r, now) / 60);
        return {
          date: formatDateOnly(r.attendanceDate),
          employeeCode: r.employee.employeeCode,
          fullName: r.employee.fullName,
          department: r.employee.department.name,
          designation: r.employee.designation.title,
          shift: r.shift?.name ?? "",
          scheduledStart: r.scheduledStartTime ?? "",
          scheduledEnd: r.scheduledEndTime ?? "",
          checkIn: formatLocalTime(r.checkInAt, policy.timezone) ?? "",
          checkOut: formatLocalTime(r.checkOutAt, policy.timezone) ?? "",
          durationMinutes: liveMinutes,
          lateMinutes: r.lateMinutes,
          status: r.isOnHold && !r.checkOutAt ? "ON_HOLD" : r.status,
          corrected: r.hasCorrection ? "Yes" : "No",
        };
      });

      if (format === "xlsx") {
        return buildExcelResponse(
          [
            {
              name: "Attendance Records",
              columns: [
                { header: "Date", key: "date" },
                { header: "Employee ID", key: "employeeCode" },
                { header: "Employee Name", key: "fullName" },
                { header: "Department", key: "department" },
                { header: "Designation", key: "designation" },
                { header: "Shift", key: "shift" },
                { header: "Scheduled Start", key: "scheduledStart" },
                { header: "Scheduled End", key: "scheduledEnd" },
                { header: "Check In (Local)", key: "checkIn" },
                { header: "Check Out (Local)", key: "checkOut" },
                { header: "Duration (Minutes)", key: "durationMinutes" },
                { header: "Late (Minutes)", key: "lateMinutes" },
                { header: "Status", key: "status" },
                { header: "Corrected", key: "corrected" },
              ],
              rows: mapped,
            },
          ],
          "attendance-report.xlsx",
        );
      }

      return buildCsvResponse(
        [
          "Date",
          "Employee ID",
          "Employee Name",
          "Department",
          "Designation",
          "Shift",
          "Scheduled Start",
          "Scheduled End",
          "Check In (Local)",
          "Check Out (Local)",
          "Duration (Minutes)",
          "Late (Minutes)",
          "Status",
          "Corrected",
        ],
        mapped.map((m) => [
          m.date,
          m.employeeCode,
          m.fullName,
          m.department,
          m.designation,
          m.shift,
          m.scheduledStart,
          m.scheduledEnd,
          m.checkIn,
          m.checkOut,
          m.durationMinutes,
          m.lateMinutes,
          m.status,
          m.corrected,
        ]),
        "attendance-report.csv",
      );
    }

    const { page, limit, skip } = parsePagination(searchParams, 20, 100);
    const [total, items] = await Promise.all([
      prisma.attendance.count({ where }),
      prisma.attendance.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ attendanceDate: "desc" }, { checkInAt: "desc" }],
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              avatarUrl: true,
              department: { select: { id: true, name: true, code: true } },
              designation: { select: { id: true, title: true } },
            },
          },
          shift: { select: { id: true, name: true, code: true, startTime: true, endTime: true } },
        },
      }),
    ]);

    const now = new Date();
    return ok(
      items.map((r) => {
        const liveMinutes = r.checkOutAt
          ? r.workDurationMinutes
          : Math.floor(computeLiveWorkSeconds(r, now) / 60);
        return {
          ...r,
          status: r.isOnHold && !r.checkOutAt ? "ON_HOLD" : r.status,
          workDurationMinutes: liveMinutes,
          attendanceDate: formatDateOnly(r.attendanceDate),
          checkInLocalTime: formatLocalTime(r.checkInAt, policy.timezone),
          checkOutLocalTime: formatLocalTime(r.checkOutAt, policy.timezone),
        };
      }),
      {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
