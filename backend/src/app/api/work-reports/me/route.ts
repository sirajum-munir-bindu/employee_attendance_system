import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, getLocalDateString, parseDateOnly } from "@/lib/timezone";
import { canEmployeeEditReport, summarizeActivities } from "@/lib/work-report";

export async function GET(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const policy = await getActivePolicy(ctx.organizationId);
    const todayIso = getLocalDateString(new Date(), policy.timezone);
    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date") || todayIso;

    const [todayReport, recentReports] = await Promise.all([
      prisma.workReport.findUnique({
        where: {
          employeeId_reportDate: {
            employeeId: ctx.employeeId,
            reportDate: parseDateOnly(dateParam),
          },
        },
        include: {
          activities: { orderBy: { createdAt: "desc" } },
        },
      }),
      prisma.workReport.findMany({
        where: { organizationId: ctx.organizationId, employeeId: ctx.employeeId },
        orderBy: { reportDate: "desc" },
        take: 14,
        include: {
          activities: { orderBy: { createdAt: "desc" } },
        },
      }),
    ]);

    const formatReport = (r: NonNullable<typeof todayReport>) => {
      const counts = summarizeActivities(r.activities);
      const editability = canEmployeeEditReport(r);
      return {
        ...r,
        reportDate: formatDateOnly(r.reportDate),
        canEdit: editability.allowed,
        lockReason: editability.reason ?? null,
        completedCount: counts.completedCount,
        pendingCount: counts.pendingCount,
        activities: r.activities.map((a) => ({
          ...a,
          activityDate: formatDateOnly(a.activityDate),
        })),
      };
    };

    return ok({
      timezone: policy.timezone,
      deadlineTime: policy.workReportDeadlineTime,
      selectedDate: dateParam,
      currentReport: todayReport ? formatReport(todayReport) : null,
      recentReports: recentReports.map(formatReport),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
