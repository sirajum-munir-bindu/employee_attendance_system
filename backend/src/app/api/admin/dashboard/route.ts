import { AttendanceStatus, RequestStatus, RosterStatus, WorkTaskStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, formatLocalTime, getLocalDateString, parseDateOnly } from "@/lib/timezone";

export async function GET(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const orgId = admin.organizationId;
    const policy = await getActivePolicy(orgId);
    const { searchParams } = new URL(req.url);
    const dateIso = searchParams.get("date") || getLocalDateString(new Date(), policy.timezone);
    const targetDate = parseDateOnly(dateIso);

    const [
      activeEmployees,
      departments,
      rostersToday,
      attendancesToday,
      workReportsToday,
      pendingCorrections,
      pendingLeaves,
      recentAttendance,
      holidayToday,
    ] = await Promise.all([
      prisma.employeeProfile.findMany({
        where: { organizationId: orgId, isActive: true, deletedAt: null },
        select: { id: true, departmentId: true },
      }),
      prisma.department.findMany({
        where: { organizationId: orgId, isActive: true },
        select: { id: true, name: true, code: true },
        orderBy: { name: "asc" },
      }),
      prisma.employeeRoster.findMany({
        where: { organizationId: orgId, rosterDate: targetDate },
        select: { employeeId: true, status: true },
      }),
      prisma.attendance.findMany({
        where: { organizationId: orgId, attendanceDate: targetDate },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              departmentId: true,
              department: { select: { name: true } },
            },
          },
        },
      }),
      prisma.workReport.findMany({
        where: { organizationId: orgId, reportDate: targetDate },
        include: { activities: true },
      }),
      prisma.attendanceCorrectionRequest.findMany({
        where: { organizationId: orgId, status: RequestStatus.PENDING },
        orderBy: { createdAt: "desc" },
        take: 10,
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
      prisma.leaveRequest.count({ where: { organizationId: orgId, status: RequestStatus.PENDING } }),
      prisma.attendance.findMany({
        where: { organizationId: orgId, attendanceDate: targetDate, checkInAt: { not: null } },
        orderBy: { updatedAt: "desc" },
        take: 12,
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
      }),
      prisma.holiday.findUnique({
        where: { organizationId_holidayDate: { organizationId: orgId, holidayDate: targetDate } },
      }),
    ]);

    const scheduledIds = new Set(
      rostersToday.filter((r) => r.status === RosterStatus.SCHEDULED).map((r) => r.employeeId),
    );
    const leaveRosterIds = new Set(
      rostersToday.filter((r) => r.status === RosterStatus.ON_LEAVE).map((r) => r.employeeId),
    );
    const attByEmp = new Map(attendancesToday.map((a) => [a.employeeId, a]));

    let checkedInCount = 0;
    let checkedOutCount = 0;
    let currentlyPresentCount = 0;
    let lateCount = 0;
    let onLeaveCount = 0;
    let absentCount = 0;

    for (const emp of activeEmployees) {
      const att = attByEmp.get(emp.id);
      if (att) {
        if (att.checkInAt) checkedInCount++;
        if (att.checkOutAt || att.status === AttendanceStatus.CHECKED_OUT) checkedOutCount++;
        if (att.checkInAt && !att.checkOutAt) currentlyPresentCount++;
        if (att.isLate || att.status === AttendanceStatus.LATE) lateCount++;
        if (att.status === AttendanceStatus.ON_LEAVE) onLeaveCount++;
        if (att.status === AttendanceStatus.ABSENT) absentCount++;
      } else if (leaveRosterIds.has(emp.id)) {
        onLeaveCount++;
      } else if (scheduledIds.has(emp.id)) {
        absentCount++;
      }
    }

    const departmentBreakdown = departments.map((dept) => {
      const deptEmps = activeEmployees.filter((e) => e.departmentId === dept.id);
      const deptPresent = deptEmps.filter((e) => {
        const a = attByEmp.get(e.id);
        return Boolean(a?.checkInAt);
      }).length;
      const deptLate = deptEmps.filter((e) => attByEmp.get(e.id)?.isLate).length;
      const deptOnLeave = deptEmps.filter(
        (e) => attByEmp.get(e.id)?.status === AttendanceStatus.ON_LEAVE || leaveRosterIds.has(e.id),
      ).length;
      return {
        departmentId: dept.id,
        name: dept.name,
        code: dept.code,
        totalEmployees: deptEmps.length,
        present: deptPresent,
        late: deptLate,
        onLeave: deptOnLeave,
      };
    });

    const submittedWorkReports = workReportsToday.filter((w) => w.status === "SUBMITTED").length;
    const allActivities = workReportsToday.flatMap((w) => w.activities);
    const completedActivities = allActivities.filter((a) => a.status === WorkTaskStatus.COMPLETED).length;
    const pendingActivities = allActivities.filter((a) => a.status !== WorkTaskStatus.COMPLETED).length;

    return ok({
      date: dateIso,
      timezone: policy.timezone,
      holiday: holidayToday,
      kpis: {
        totalActiveEmployees: activeEmployees.length,
        scheduledToday: scheduledIds.size,
        checkedIn: checkedInCount,
        checkedOut: checkedOutCount,
        currentlyPresent: currentlyPresentCount,
        lateEmployees: lateCount,
        absentEmployees: absentCount,
        onLeaveEmployees: onLeaveCount,
        dailyWorkReportsSubmitted: submittedWorkReports,
        totalWorkReportsStarted: workReportsToday.length,
        pendingCorrectionRequests: pendingCorrections.length,
        pendingLeaveRequests: pendingLeaves,
      },
      departmentBreakdown,
      dailyWorkSummary: {
        reportsCount: workReportsToday.length,
        submittedCount: submittedWorkReports,
        totalActivities: allActivities.length,
        completedActivities,
        pendingActivities,
      },
      recentActivity: recentAttendance.map((r) => ({
        id: r.id,
        employee: r.employee,
        status: r.status,
        isLate: r.isLate,
        checkInLocalTime: formatLocalTime(r.checkInAt, policy.timezone),
        checkOutLocalTime: formatLocalTime(r.checkOutAt, policy.timezone),
        workDurationMinutes: r.workDurationMinutes,
      })),
      pendingCorrections: pendingCorrections.map((c) => ({
        ...c,
        requestedDate: formatDateOnly(c.requestedDate),
        requestedCheckInLocalTime: formatLocalTime(c.requestedCheckInAt, policy.timezone),
        requestedCheckOutLocalTime: formatLocalTime(c.requestedCheckOutAt, policy.timezone),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
