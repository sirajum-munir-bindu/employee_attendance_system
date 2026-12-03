import { NextResponse } from "next/server";
import { AttendanceStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, ok, parsePagination } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, formatLocalTime, parseDateOnly } from "@/lib/timezone";

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const policy = await getActivePolicy();
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const dateParam = searchParams.get("date");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const departmentId = searchParams.get("departmentId")?.trim();
    const employeeId = searchParams.get("employeeId")?.trim();
    const statusParam = searchParams.get("status")?.trim();
    const search = searchParams.get("search")?.trim();

    const where: Prisma.AttendanceWhereInput = {};
    if (dateParam) {
      where.attendanceDate = parseDateOnly(dateParam);
    } else if (fromParam || toParam) {
      where.attendanceDate = {
        ...(fromParam ? { gte: parseDateOnly(fromParam) } : {}),
        ...(toParam ? { lte: parseDateOnly(toParam) } : {}),
      };
    }
    if (employeeId) where.employeeId = employeeId;
    if (statusParam && statusParam in AttendanceStatus) {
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

    if (format === "csv") {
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

      const header = [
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
      ].join(",");

      const lines = rows.map((r) =>
        [
          formatDateOnly(r.attendanceDate),
          r.employee.employeeCode,
          r.employee.fullName,
          r.employee.department.name,
          r.employee.designation.title,
          r.shift?.name ?? "",
          r.scheduledStartTime ?? "",
          r.scheduledEndTime ?? "",
          formatLocalTime(r.checkInAt, policy.timezone) ?? "",
          formatLocalTime(r.checkOutAt, policy.timezone) ?? "",
          r.workDurationMinutes,
          r.lateMinutes,
          r.status,
          r.hasCorrection ? "Yes" : "No",
        ]
          .map(csvCell)
          .join(","),
      );

      const csv = [header, ...lines].join("\n");
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="attendance-report.csv"`,
        },
      });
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

    return ok(
      items.map((r) => ({
        ...r,
        attendanceDate: formatDateOnly(r.attendanceDate),
        checkInLocalTime: formatLocalTime(r.checkInAt, policy.timezone),
        checkOutLocalTime: formatLocalTime(r.checkOutAt, policy.timezone),
      })),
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
