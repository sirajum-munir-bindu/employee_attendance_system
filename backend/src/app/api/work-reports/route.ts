import { NextResponse } from "next/server";
import { Prisma, WorkReportStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, ok, parsePagination } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { summarizeActivities } from "@/lib/work-report";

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
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const dateParam = searchParams.get("date");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const departmentId = searchParams.get("departmentId")?.trim();
    const employeeId = searchParams.get("employeeId")?.trim();
    const project = searchParams.get("project")?.trim();
    const statusParam = searchParams.get("status")?.trim();

    const where: Prisma.WorkReportWhereInput = {};
    if (dateParam) {
      where.reportDate = parseDateOnly(dateParam);
    } else if (fromParam || toParam) {
      where.reportDate = {
        ...(fromParam ? { gte: parseDateOnly(fromParam) } : {}),
        ...(toParam ? { lte: parseDateOnly(toParam) } : {}),
      };
    }
    if (employeeId) where.employeeId = employeeId;
    if (departmentId) {
      where.employee = { departmentId };
    }
    if (statusParam && statusParam in WorkReportStatus) {
      where.status = statusParam as WorkReportStatus;
    }
    if (project) {
      where.activities = {
        some: {
          departmentOrProject: { contains: project, mode: "insensitive" },
        },
      };
    }

    if (format === "csv") {
      const rows = await prisma.workReport.findMany({
        where,
        orderBy: [{ reportDate: "desc" }],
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
          activities: true,
        },
      });

      const header = [
        "Date",
        "Employee ID",
        "Employee Name",
        "Department",
        "Report Status",
        "Total Activities",
        "Completed",
        "Pending",
        "Total Time (Minutes)",
        "Completion %",
        "Summary",
      ].join(",");

      const lines = rows.map((r) => {
        const s = summarizeActivities(r.activities);
        return [
          formatDateOnly(r.reportDate),
          r.employee.employeeCode,
          r.employee.fullName,
          r.employee.department.name,
          r.status,
          r.activities.length,
          s.completedCount,
          s.pendingCount,
          r.totalMinutesSpent,
          r.completionPercentage,
          r.summary ?? "",
        ]
          .map(csvCell)
          .join(",");
      });

      return new NextResponse([header, ...lines].join("\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="work-reports.csv"`,
        },
      });
    }

    const { page, limit, skip } = parsePagination(searchParams, 20, 100);
    const [total, items] = await Promise.all([
      prisma.workReport.count({ where }),
      prisma.workReport.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ reportDate: "desc" }, { updatedAt: "desc" }],
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              department: { select: { id: true, name: true, code: true } },
              designation: { select: { id: true, title: true } },
            },
          },
          activities: {
            ...(project
              ? { where: { departmentOrProject: { contains: project, mode: "insensitive" } } }
              : {}),
            orderBy: { createdAt: "desc" },
          },
        },
      }),
    ]);

    return ok(
      items.map((r) => {
        const counts = summarizeActivities(r.activities);
        return {
          ...r,
          reportDate: formatDateOnly(r.reportDate),
          completedCount: counts.completedCount,
          pendingCount: counts.pendingCount,
          activities: r.activities.map((a) => ({
            ...a,
            activityDate: formatDateOnly(a.activityDate),
          })),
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
