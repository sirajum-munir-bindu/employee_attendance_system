import { Prisma, WorkReportStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, ok, parsePagination } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { buildCsvResponse, buildExcelResponse } from "@/lib/export-utils";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { summarizeActivities } from "@/lib/work-report";

export async function GET(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const dateParam = searchParams.get("date");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const departmentId = searchParams.get("departmentId")?.trim();
    const employeeId = searchParams.get("employeeId")?.trim();
    const project = searchParams.get("project")?.trim();
    const statusParam = searchParams.get("status")?.trim();

    const where: Prisma.WorkReportWhereInput = {
      organizationId: admin.organizationId,
    };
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

    if (format === "xlsx" || format === "csv") {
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
          activities: {
            ...(project
              ? { where: { departmentOrProject: { contains: project, mode: "insensitive" } } }
              : {}),
            orderBy: { createdAt: "asc" },
          },
        },
      });

      const summaryRows = rows.map((r) => {
        const s = summarizeActivities(r.activities);
        return {
          date: formatDateOnly(r.reportDate),
          employeeCode: r.employee.employeeCode,
          fullName: r.employee.fullName,
          department: r.employee.department.name,
          status: r.status,
          totalActivities: r.activities.length,
          completed: s.completedCount,
          pending: s.pendingCount,
          totalMinutes: r.totalMinutesSpent,
          completionPct: r.completionPercentage,
          summary: r.summary ?? "",
        };
      });

      if (format === "xlsx") {
        const activityRows = rows.flatMap((r) =>
          r.activities.map((a) => ({
            date: formatDateOnly(r.reportDate),
            employeeCode: r.employee.employeeCode,
            fullName: r.employee.fullName,
            department: r.employee.department.name,
            title: a.title,
            description: a.description,
            project: a.departmentOrProject,
            category: a.taskCategory,
            status: a.status,
            priority: a.priority,
            timeSpentMinutes: a.timeSpentMinutes,
            completionPct: a.completionPercentage,
          })),
        );

        return buildExcelResponse(
          [
            {
              name: "Work Reports Summary",
              columns: [
                { header: "Date", key: "date" },
                { header: "Employee ID", key: "employeeCode" },
                { header: "Employee Name", key: "fullName" },
                { header: "Department", key: "department" },
                { header: "Report Status", key: "status" },
                { header: "Total Activities", key: "totalActivities" },
                { header: "Completed", key: "completed" },
                { header: "Pending", key: "pending" },
                { header: "Total Time (Minutes)", key: "totalMinutes" },
                { header: "Completion %", key: "completionPct" },
                { header: "Summary", key: "summary" },
              ],
              rows: summaryRows,
            },
            {
              name: "Detailed Activities",
              columns: [
                { header: "Date", key: "date" },
                { header: "Employee ID", key: "employeeCode" },
                { header: "Employee Name", key: "fullName" },
                { header: "Department", key: "department" },
                { header: "Task Title", key: "title" },
                { header: "Description", key: "description" },
                { header: "Project", key: "project" },
                { header: "Category", key: "category" },
                { header: "Task Status", key: "status" },
                { header: "Priority", key: "priority" },
                { header: "Time (Minutes)", key: "timeSpentMinutes" },
                { header: "Completion %", key: "completionPct" },
              ],
              rows: activityRows,
            },
          ],
          "work-reports.xlsx",
        );
      }

      return buildCsvResponse(
        [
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
        ],
        summaryRows.map((m) => [
          m.date,
          m.employeeCode,
          m.fullName,
          m.department,
          m.status,
          m.totalActivities,
          m.completed,
          m.pending,
          m.totalMinutes,
          m.completionPct,
          m.summary,
        ]),
        "work-reports.csv",
      );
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
