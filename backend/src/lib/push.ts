import {
  AttendanceStatus,
  OrganizationRole,
  OrganizationStatus,
  Prisma,
  RosterStatus,
  WorkReportStatus,
} from "@prisma/client";
import { prisma } from "./prisma";
import { getActivePolicy } from "./policy";
import {
  formatDateOnly,
  getLocalDateString,
  getLocalDayOfWeek,
  localDateTimeToUtc,
  parseDateOnly,
} from "./timezone";

interface ExpoPushPayload {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

const EXPO_PUSH_ENDPOINT = "https://exp.host/--/api/v2/push/send";

function isExpoPushToken(token: string | null | undefined): token is string {
  if (!token) return false;
  return token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken[");
}

/**
 * Sends push messages through Expo Push API and cleans up unregistered device tokens.
 */
export async function sendExpoPushMessages(messages: ExpoPushPayload[]): Promise<void> {
  const valid = messages.filter((m) => isExpoPushToken(m.to));
  if (valid.length === 0) return;

  try {
    const res = await fetch(EXPO_PUSH_ENDPOINT, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-Encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        valid.map((m) => ({
          to: m.to,
          title: m.title,
          body: m.body,
          sound: "default",
          priority: "high",
          channelId: "attendance-alerts",
          data: m.data ?? {},
        })),
      ),
    });

    const json = (await res.json().catch(() => null)) as {
      data?: Array<{ status?: string; details?: { error?: string } }>;
    } | null;

    const deadTokens: string[] = [];
    if (Array.isArray(json?.data)) {
      json.data.forEach((ticket, idx) => {
        if (
          ticket?.status === "error" &&
          ticket?.details?.error === "DeviceNotRegistered" &&
          valid[idx]?.to
        ) {
          deadTokens.push(valid[idx].to);
        }
      });
    }

    if (deadTokens.length > 0) {
      await prisma.user.updateMany({
        where: { expoPushToken: { in: deadTokens } },
        data: { expoPushToken: null },
      });
    }
  } catch (err) {
    console.error("Failed to send Expo push notification:", err);
  }
}

/**
 * Creates org-scoped DB notification entries and sends remote push notifications
 * ONLY to active Admins/HR Managers belonging to the same organization.
 */
export async function notifyAdminsOnEmployeeCheckIn(params: {
  organizationId: string;
  actorUserId: string;
  employeeName: string;
  employeeCode: string;
  departmentName?: string | null;
  checkInTime: string;
  attendanceDate: string;
  isLate: boolean;
  lateMinutes: number;
}): Promise<void> {
  try {
    const adminMemberships = await prisma.organizationMembership.findMany({
      where: {
        organizationId: params.organizationId,
        role: { in: [OrganizationRole.ORG_ADMIN, OrganizationRole.HR_MANAGER] },
        isActive: true,
        userId: { not: params.actorUserId },
        user: { isActive: true },
      },
      select: {
        user: { select: { id: true, expoPushToken: true } },
      },
    });

    if (adminMemberships.length === 0) return;

    const admins = adminMemberships.map((m) => m.user);
    const title = params.isLate ? "Late Employee Check-In" : "Employee Check-In";
    const deptPart = params.departmentName ? ` (${params.departmentName})` : "";
    const latePart = params.isLate ? ` • ${params.lateMinutes}m late` : "";
    const body = `${params.employeeName}${deptPart} checked in at ${params.checkInTime}${latePart}`;
    const metadata = {
      type: "ATTENDANCE_CHECK_IN",
      organizationId: params.organizationId,
      attendanceDate: params.attendanceDate,
      employeeCode: params.employeeCode,
      isLate: params.isLate,
    };

    await prisma.notification.createMany({
      data: admins.map((a) => ({
        organizationId: params.organizationId,
        userId: a.id,
        title,
        body,
        type: "ATTENDANCE_CHECK_IN",
        metadata: metadata as unknown as Prisma.InputJsonValue,
      })),
    });

    const pushMessages: ExpoPushPayload[] = admins
      .filter((a) => isExpoPushToken(a.expoPushToken))
      .map((a) => ({
        to: a.expoPushToken!,
        title,
        body,
        data: metadata,
      }));

    if (pushMessages.length > 0) {
      await sendExpoPushMessages(pushMessages);
    }
  } catch (err) {
    console.error("Failed to notify admins on check-in:", err);
  }
}

export type ReminderKind = "checkin" | "work_report" | "auto";

async function sendOrganizationReminders(
  organizationId: string,
  options?: { kind?: ReminderKind; force?: boolean },
): Promise<{
  organizationId: string;
  kind: "checkin" | "work_report";
  date: string;
  targeted: number;
  pushed: number;
  skippedReason?: string;
}> {
  const policy = await getActivePolicy(organizationId);
  const now = new Date();
  const todayIso = getLocalDateString(now, policy.timezone);
  const todayDate = parseDateOnly(todayIso);
  const dow = getLocalDayOfWeek(todayIso);

  let resolvedKind: "checkin" | "work_report";
  if (options?.kind === "checkin" || options?.kind === "work_report") {
    resolvedKind = options.kind;
  } else {
    const localHour = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: policy.timezone,
        hour: "2-digit",
        hour12: false,
      }).format(now),
    );
    resolvedKind = localHour >= 15 ? "work_report" : "checkin";
  }

  const holiday = await prisma.holiday.findUnique({
    where: {
      organizationId_holidayDate: { organizationId, holidayDate: todayDate },
    },
  });
  if (!options?.force && (holiday || policy.weekendDays.includes(dow))) {
    return {
      organizationId,
      kind: resolvedKind,
      date: todayIso,
      targeted: 0,
      pushed: 0,
      skippedReason: holiday ? `Holiday: ${holiday.title}` : "Configured weekend day",
    };
  }

  const dayStartUtc = localDateTimeToUtc(todayIso, "00:00", policy.timezone);
  const notifType =
    resolvedKind === "checkin" ? "REMINDER_CHECK_IN" : "REMINDER_WORK_REPORT";

  const [employees, attendances, rosters, approvedLeaves, workReports, alreadySentToday] =
    await Promise.all([
      prisma.employeeProfile.findMany({
        where: {
          organizationId,
          isActive: true,
          deletedAt: null,
          user: {
            isActive: true,
            remindersEnabled: true,
          },
          membership: { is: { isActive: true } },
        },
        include: {
          user: { select: { id: true, expoPushToken: true } },
          defaultShift: { select: { startTime: true } },
        },
      }),
      prisma.attendance.findMany({
        where: { organizationId, attendanceDate: todayDate },
        select: { employeeId: true, checkInAt: true, status: true },
      }),
      prisma.employeeRoster.findMany({
        where: { organizationId, rosterDate: todayDate },
        orderBy: { startTime: "asc" },
        select: { employeeId: true, status: true, startTime: true, customStartTime: true },
      }),
      prisma.leaveRequest.findMany({
        where: {
          organizationId,
          status: "APPROVED",
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
        select: { employeeId: true },
      }),
      resolvedKind === "work_report"
        ? prisma.workReport.findMany({
            where: { organizationId, reportDate: todayDate },
            select: { employeeId: true, status: true },
          })
        : Promise.resolve([]),
      options?.force
        ? Promise.resolve([])
        : prisma.notification.findMany({
            where: { organizationId, type: notifType, createdAt: { gte: dayStartUtc } },
            select: { userId: true },
          }),
    ]);

  const attMap = new Map(attendances.map((a) => [a.employeeId, a]));
  const leaveSet = new Set(approvedLeaves.map((l) => l.employeeId));
  const reportMap = new Map(workReports.map((w) => [w.employeeId, w.status]));
  const sentUserSet = new Set(alreadySentToday.map((n) => n.userId));

  const rosterByEmp = new Map<string, typeof rosters>();
  for (const r of rosters) {
    const list = rosterByEmp.get(r.employeeId) ?? [];
    list.push(r);
    rosterByEmp.set(r.employeeId, list);
  }

  const notificationsToCreate: Prisma.NotificationCreateManyInput[] = [];
  const pushMessages: ExpoPushPayload[] = [];

  for (const emp of employees) {
    if (sentUserSet.has(emp.user.id)) continue;
    if (leaveSet.has(emp.id)) continue;

    const empRosters = rosterByEmp.get(emp.id) ?? [];
    if (
      empRosters.length > 0 &&
      !empRosters.some((r) => r.status === RosterStatus.SCHEDULED)
    ) {
      continue;
    }

    const att = attMap.get(emp.id);
    if (att?.status === AttendanceStatus.ON_LEAVE || att?.status === AttendanceStatus.HOLIDAY) {
      continue;
    }

    const firstName = emp.fullName.split(" ")[0] || emp.fullName;

    if (resolvedKind === "checkin") {
      if (att?.checkInAt) continue;
      const firstRoster = empRosters.find((r) => r.status === RosterStatus.SCHEDULED);
      const shiftStart =
        firstRoster?.customStartTime ||
        firstRoster?.startTime ||
        emp.defaultShift?.startTime ||
        policy.officeStartTime;

      const title = "Daily Attendance Reminder";
      const body = `Good morning ${firstName}! Shift starts at ${shiftStart}. Please check in on OfficeSync.`;

      notificationsToCreate.push({
        organizationId,
        userId: emp.user.id,
        title,
        body,
        type: notifType,
        metadata: {
          organizationId,
          date: formatDateOnly(todayDate),
          kind: "checkin",
        } as unknown as Prisma.InputJsonValue,
      });

      if (isExpoPushToken(emp.user.expoPushToken)) {
        pushMessages.push({
          to: emp.user.expoPushToken,
          title,
          body,
          data: { type: notifType, date: todayIso, organizationId },
        });
      }
    } else {
      const reportStatus = reportMap.get(emp.id);
      if (
        reportStatus === WorkReportStatus.SUBMITTED ||
        reportStatus === WorkReportStatus.LOCKED
      ) {
        continue;
      }
      if (!att?.checkInAt && empRosters.length === 0) {
        continue;
      }

      const title = "Daily Work Update Reminder";
      const body = `Hi ${firstName}, please log your tasks and submit your daily work report before ${policy.workReportDeadlineTime}.`;

      notificationsToCreate.push({
        organizationId,
        userId: emp.user.id,
        title,
        body,
        type: notifType,
        metadata: {
          organizationId,
          date: formatDateOnly(todayDate),
          kind: "work_report",
        } as unknown as Prisma.InputJsonValue,
      });

      if (isExpoPushToken(emp.user.expoPushToken)) {
        pushMessages.push({
          to: emp.user.expoPushToken,
          title,
          body,
          data: { type: notifType, date: todayIso, organizationId },
        });
      }
    }
  }

  if (notificationsToCreate.length > 0) {
    await prisma.notification.createMany({ data: notificationsToCreate });
  }
  if (pushMessages.length > 0) {
    await sendExpoPushMessages(pushMessages);
  }

  return {
    organizationId,
    kind: resolvedKind,
    date: todayIso,
    targeted: notificationsToCreate.length,
    pushed: pushMessages.length,
  };
}

/**
 * Sends background push notifications & in-app notifications for daily check-in
 * and daily work report reminders scoped per organization (or one target organization).
 */
export async function sendDailyAttendanceReminders(options?: {
  organizationId?: string;
  kind?: ReminderKind;
  force?: boolean;
}): Promise<{
  kind: "checkin" | "work_report";
  date: string;
  targeted: number;
  pushed: number;
  organizationsProcessed: number;
  skippedReason?: string;
}> {
  if (options?.organizationId) {
    const res = await sendOrganizationReminders(options.organizationId, options);
    return {
      kind: res.kind,
      date: res.date,
      targeted: res.targeted,
      pushed: res.pushed,
      organizationsProcessed: 1,
      skippedReason: res.skippedReason,
    };
  }

  const activeOrgs = await prisma.organization.findMany({
    where: { status: OrganizationStatus.ACTIVE },
    select: { id: true },
  });

  let targeted = 0;
  let pushed = 0;
  let lastKind: "checkin" | "work_report" = "checkin";
  let lastDate = getLocalDateString(new Date());

  for (const org of activeOrgs) {
    const res = await sendOrganizationReminders(org.id, options);
    targeted += res.targeted;
    pushed += res.pushed;
    lastKind = res.kind;
    lastDate = res.date;
  }

  return {
    kind: lastKind,
    date: lastDate,
    targeted,
    pushed,
    organizationsProcessed: activeOrgs.length,
  };
}

/**
 * Broadcasts an admin-posted company notice as in-app notifications and Expo pushes
 * ONLY to active members of that organization.
 */
export async function notifyAllEmployeesOnNotice(params: {
  organizationId: string;
  actorUserId: string;
  noticeId: string;
  title: string;
  content: string;
  priority: string;
}): Promise<void> {
  try {
    const memberships = await prisma.organizationMembership.findMany({
      where: {
        organizationId: params.organizationId,
        isActive: true,
        user: { isActive: true },
      },
      select: {
        user: { select: { id: true, expoPushToken: true } },
      },
    });
    const users = memberships.map((m) => m.user);
    if (users.length === 0) return;

    const prefix =
      params.priority === "URGENT"
        ? "[URGENT Notice] "
        : params.priority === "IMPORTANT"
          ? "[Important Notice] "
          : "Notice: ";
    const notifTitle = `${prefix}${params.title}`.slice(0, 120);
    const notifBody =
      params.content.length > 180 ? `${params.content.slice(0, 177)}...` : params.content;
    const metadata = {
      type: "COMPANY_NOTICE",
      organizationId: params.organizationId,
      noticeId: params.noticeId,
      priority: params.priority,
    };

    const recipientUsers = users.filter((u) => u.id !== params.actorUserId);
    const targets = recipientUsers.length > 0 ? recipientUsers : users;

    await prisma.notification.createMany({
      data: targets.map((u) => ({
        organizationId: params.organizationId,
        userId: u.id,
        title: notifTitle,
        body: notifBody,
        type: "COMPANY_NOTICE",
        metadata: metadata as unknown as Prisma.InputJsonValue,
      })),
    });

    const pushMessages: ExpoPushPayload[] = targets
      .filter((u) => isExpoPushToken(u.expoPushToken))
      .map((u) => ({
        to: u.expoPushToken!,
        title: notifTitle,
        body: notifBody,
        data: metadata,
      }));

    if (pushMessages.length > 0) {
      await sendExpoPushMessages(pushMessages);
    }
  } catch (err) {
    console.error("Failed to broadcast notice notification:", err);
  }
}
