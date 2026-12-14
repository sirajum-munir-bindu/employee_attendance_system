import {
  AttendanceStatus,
  EmploymentStatus,
  OrganizationRole,
  OrganizationStatus,
  PlatformRole,
  PrismaClient,
  RequestStatus,
  RosterStatus,
  SubscriptionStatus,
  UserRole,
  WorkPriority,
  WorkReportStatus,
  WorkTaskStatus,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import { OFFICE_TIME_SLOTS } from "../src/lib/office-slots";

const prisma = new PrismaClient();

function dhakaDateParts(offsetDays = 0): { dateObj: Date; iso: string; dayOfWeek: number } {
  const now = new Date();
  const dhakaNow = new Date(now.getTime() + 6 * 60 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000);
  const year = dhakaNow.getUTCFullYear();
  const month = String(dhakaNow.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dhakaNow.getUTCDate()).padStart(2, "0");
  const iso = `${year}-${month}-${day}`;
  return {
    dateObj: new Date(`${iso}T00:00:00.000Z`),
    iso,
    dayOfWeek: dhakaNow.getUTCDay(),
  };
}

function dhakaTimestamp(isoDate: string, hhmm: string): Date {
  return new Date(`${isoDate}T${hhmm}:00+06:00`);
}

// Exact slot schedule from the office timetable (0=Sun..6=Sat, 5=Fri off)
// Slot indices refer to OFFICE_TIME_SLOTS[0..14] (9:00-9:30 through 4:00-6:00)
const WEEKLY_SLOT_ASSIGNMENTS: Record<number, Record<number, string[]>> = {
  // Saturday (6)
  6: {
    0: ["Farhan"],
    1: ["Bindu"],
    2: ["Elma"],
    3: ["Farhan"],
    4: ["Khadiza"],
    5: ["Mow"],
    6: ["Bindu"],
    7: ["Farhan"],
    8: ["Elma"],
    9: ["Elma"],
    10: ["Farhan"],
    11: ["Bindu", "Uma", "Rishad"],
    12: ["Bindu", "Uma", "Rishad"],
    13: ["Bindu", "Uma", "Rishad"],
    14: ["Israt", "Maisha", "Farhan", "Bindu"],
  },
  // Sunday (0)
  0: {
    0: ["Mow"],
    1: ["Khadiza"],
    2: ["Bindu"],
    3: ["Bindu"],
    4: ["Elma"],
    5: ["Farhan"],
    6: ["Bindu"],
    7: ["Farhan"],
    8: ["Farhan"],
    9: ["Bindu"],
    11: ["Israt", "Maisha", "Farhan", "Bindu"],
    12: ["Israt", "Maisha", "Farhan", "Bindu"],
    13: ["Israt", "Maisha", "Farhan", "Bindu"],
    14: ["Farhan", "Bindu", "Maisha", "Uma"],
  },
  // Monday (1)
  1: {
    4: ["Mow"],
    11: ["Uma", "Farhan"],
    12: ["Uma", "Farhan"],
    13: ["Uma", "Farhan"],
    14: ["Uma", "Rishad"],
  },
  // Tuesday (2)
  2: {
    11: ["Israt", "Maisha", "Bindu", "Uma"],
    12: ["Israt", "Maisha", "Bindu", "Uma"],
    13: ["Israt", "Maisha", "Bindu", "Uma"],
    14: ["Israt", "Maisha", "Bindu", "Uma"],
  },
  // Wednesday (3)
  3: {
    11: ["Israt", "Maisha", "Bindu", "Uma"],
    12: ["Israt", "Maisha", "Bindu", "Uma"],
    13: ["Israt", "Maisha", "Bindu", "Uma"],
    14: ["Israt", "Maisha", "Bindu", "Rishad"],
  },
  // Thursday (4)
  4: {
    11: ["Israt", "Maisha", "Bindu", "Uma"],
    12: ["Israt", "Maisha", "Bindu", "Rishad"],
    13: ["Israt", "Maisha", "Bindu", "Rishad"],
    14: ["Israt", "Maisha", "Farhan", "Bindu"],
  },
};

// Arif Hossain's attending office time slots (exact slots from the 9:00 - 6:00 table)
const ARIF_SLOTS_BY_DOW: Record<number, number[]> = {
  6: [0, 2, 5, 11, 12, 14], // Sat: 9:00-9:30, 10:00-10:30, 11:30-12:00, 2:30-3:00, 3:00-3:30, 4:00-6:00
  0: [0, 2, 5, 11, 12, 14], // Sun
  1: [4, 11, 12, 14],       // Mon: 11:00-11:30, 2:30-3:00, 3:00-3:30, 4:00-6:00
  2: [11, 12, 13, 14],      // Tue: 2:30-3:00, 3:00-3:30, 3:30-4:00, 4:00-6:00
  3: [11, 12, 13, 14],      // Wed
  4: [11, 12, 13, 14],      // Thu
};

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEV_SEED !== "true") {
    throw new Error("Refusing to run development seed in production without ALLOW_DEV_SEED=true");
  }

  console.log("Seeding multi-tenant development database...");

  // 0. Platform Settings, Subscription Plans & Default Organization (ORG-0001)
  await prisma.platformSetting.upsert({
    where: { id: "platform" },
    update: {},
    create: {
      id: "platform",
      platformName: "OfficeSync SaaS",
      defaultTrialDays: 14,
      defaultMaxEmployees: 20,
      expiryWarningDays: 7,
      allowSelfRegistration: false,
    },
  });

  const planSeeds = [
    {
      code: "STARTER",
      name: "Starter",
      description: "Up to 20 employees for small teams",
      maxEmployees: 20,
      isCustomLimit: false,
      sortOrder: 1,
    },
    {
      code: "BUSINESS",
      name: "Business",
      description: "Up to 50 employees for growing organizations",
      maxEmployees: 50,
      isCustomLimit: false,
      sortOrder: 2,
    },
    {
      code: "PROFESSIONAL",
      name: "Professional",
      description: "Up to 100 employees with full analytics",
      maxEmployees: 100,
      isCustomLimit: false,
      sortOrder: 3,
    },
    {
      code: "ENTERPRISE",
      name: "Enterprise",
      description: "Custom employee limits for large enterprises",
      maxEmployees: 5000,
      isCustomLimit: true,
      sortOrder: 4,
    },
  ];
  const plans: Record<string, { id: string }> = {};
  for (const p of planSeeds) {
    plans[p.code] = await prisma.subscriptionPlan.upsert({
      where: { code: p.code },
      update: p,
      create: p,
    });
  }

  const org = await prisma.organization.upsert({
    where: { code: "ORG-0001" },
    update: {},
    create: {
      code: "ORG-0001",
      name: "OfficeSync Default Organization",
      slug: "default-organization-org-0001",
      email: "admin@company.local",
      industry: "Technology",
      status: OrganizationStatus.ACTIVE,
    },
  });
  const organizationId = org.id;

  const existingSub = await prisma.organizationSubscription.findFirst({
    where: { organizationId, isCurrent: true },
  });
  if (!existingSub) {
    await prisma.organizationSubscription.create({
      data: {
        organizationId,
        planId: plans["ENTERPRISE"].id,
        status: SubscriptionStatus.ACTIVE,
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        expiryDate: new Date("2027-12-31T00:00:00.000Z"),
        isCurrent: true,
      },
    });
  }

  // 1. Attendance Policy
  const existingPolicy = await prisma.attendancePolicy.findFirst({
    where: { organizationId, isActive: true },
  });
  if (!existingPolicy) {
    await prisma.attendancePolicy.create({
      data: {
        organizationId,
        name: "Standard Bangladesh Office Policy",
        timezone: "Asia/Dhaka",
        officeStartTime: "09:00",
        officeEndTime: "18:00",
        gracePeriodMinutes: 15,
        lateThresholdMinutes: 15,
        minimumWorkingMinutes: 480,
        workReportDeadlineTime: "23:59",
        allowCheckInBeforeMinutes: 120,
        correctionMaxDaysBack: 14,
        requireCorrectionNote: true,
        weekendDays: [5], // Friday off
        annualLeaveQuota: 14,
        casualLeaveQuota: 10,
        sickLeaveQuota: 10,
      },
    });
  }

  // 2. Departments
  const deptData = [
    { name: "Engineering", code: "ENG", description: "Software & Infrastructure Engineering" },
    { name: "Human Resources", code: "HR", description: "People Operations & Administration" },
    { name: "Product & Design", code: "PRD", description: "Product Management & UI/UX Design" },
    { name: "Operations & Support", code: "OPS", description: "Business Operations & Client Support" },
  ];
  const departments: Record<string, { id: string }> = {};
  for (const d of deptData) {
    departments[d.code] = await prisma.department.upsert({
      where: { organizationId_code: { organizationId, code: d.code } },
      update: d,
      create: { ...d, organizationId },
    });
  }

  // 3. Designations
  const desigData = [
    { title: "HR & Operations Director", level: 5 },
    { title: "HR Manager", level: 4 },
    { title: "Senior Software Engineer", level: 3 },
    { title: "Software Engineer", level: 2 },
    { title: "Product Designer", level: 2 },
    { title: "Operations Executive", level: 2 },
  ];
  const designations: Record<string, { id: string }> = {};
  for (const ds of desigData) {
    designations[ds.title] = await prisma.designation.upsert({
      where: { organizationId_title: { organizationId, title: ds.title } },
      update: ds,
      create: { ...ds, organizationId },
    });
  }

  // 4. Shifts
  const shiftData = [
    {
      name: "Office Slot Schedule (9:00 - 6:00)",
      code: "REG",
      startTime: "09:00",
      endTime: "18:00",
      graceMinutes: 15,
      lateThresholdMinutes: 15,
      minimumWorkMinutes: 240,
      isDefault: true,
    },
    {
      name: "Morning Session (9:00 - 2:00)",
      code: "MORN",
      startTime: "09:00",
      endTime: "14:00",
      graceMinutes: 15,
      lateThresholdMinutes: 15,
      minimumWorkMinutes: 240,
      isDefault: false,
    },
    {
      name: "Afternoon Session (2:30 - 6:00)",
      code: "AFT",
      startTime: "14:30",
      endTime: "18:00",
      graceMinutes: 15,
      lateThresholdMinutes: 15,
      minimumWorkMinutes: 210,
      isDefault: false,
    },
  ];
  const shifts: Record<string, { id: string; startTime: string; endTime: string }> = {};
  for (const s of shiftData) {
    shifts[s.code] = await prisma.shift.upsert({
      where: { organizationId_code: { organizationId, code: s.code } },
      update: s,
      create: { ...s, organizationId },
    });
  }

  // 5. Users & Employees (Development-only credentials)
  const devPassword = process.env.DEV_SEED_PASSWORD || "DevPass@2026!";
  const passwordHash = await bcrypt.hash(devPassword, 10);

  const usersInput = [
    {
      email: "admin@company.local",
      role: UserRole.ADMIN,
      employeeCode: "EMP-1001",
      fullName: "Tariq Rahman",
      shortKey: "Tariq",
      phone: "+8801700001001",
      deptCode: "HR",
      desigTitle: "HR & Operations Director",
      shiftCode: "REG",
    },
    {
      email: "hr@company.local",
      role: UserRole.HR_MANAGER,
      employeeCode: "EMP-1002",
      fullName: "Nusrat Jahan",
      shortKey: "Nusrat",
      phone: "+8801700001002",
      deptCode: "HR",
      desigTitle: "HR Manager",
      shiftCode: "REG",
    },
    {
      email: "employee@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1003",
      fullName: "Arif Hossain",
      shortKey: "Arif",
      phone: "+8801700001003",
      deptCode: "ENG",
      desigTitle: "Senior Software Engineer",
      shiftCode: "REG",
    },
    {
      email: "farhan@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1004",
      fullName: "Farhan",
      shortKey: "Farhan",
      phone: "+8801700001004",
      deptCode: "ENG",
      desigTitle: "Software Engineer",
      shiftCode: "REG",
    },
    {
      email: "bindu@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1005",
      fullName: "Bindu",
      shortKey: "Bindu",
      phone: "+8801700001005",
      deptCode: "ENG",
      desigTitle: "Senior Software Engineer",
      shiftCode: "REG",
    },
    {
      email: "elma@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1006",
      fullName: "Elma",
      shortKey: "Elma",
      phone: "+8801700001006",
      deptCode: "PRD",
      desigTitle: "Product Designer",
      shiftCode: "MORN",
    },
    {
      email: "khadiza@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1007",
      fullName: "Khadiza",
      shortKey: "Khadiza",
      phone: "+8801700001007",
      deptCode: "OPS",
      desigTitle: "Operations Executive",
      shiftCode: "MORN",
    },
    {
      email: "mow@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1008",
      fullName: "Mow",
      shortKey: "Mow",
      phone: "+8801700001008",
      deptCode: "PRD",
      desigTitle: "Product Designer",
      shiftCode: "MORN",
    },
    {
      email: "israt@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1009",
      fullName: "Israt",
      shortKey: "Israt",
      phone: "+8801700001009",
      deptCode: "ENG",
      desigTitle: "Software Engineer",
      shiftCode: "AFT",
    },
    {
      email: "uma@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1010",
      fullName: "Uma",
      shortKey: "Uma",
      phone: "+8801700001010",
      deptCode: "OPS",
      desigTitle: "Operations Executive",
      shiftCode: "AFT",
    },
    {
      email: "rishad@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1011",
      fullName: "Rishad",
      shortKey: "Rishad",
      phone: "+8801700001011",
      deptCode: "ENG",
      desigTitle: "Software Engineer",
      shiftCode: "AFT",
    },
    {
      email: "maisha@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1012",
      fullName: "Maisha",
      shortKey: "Maisha",
      phone: "+8801700001012",
      deptCode: "PRD",
      desigTitle: "Product Designer",
      shiftCode: "AFT",
    },
  ];

  const employeesByCode: Record<string, { id: string; userId: string; shiftCode: string }> = {};
  const employeesByShortName: Record<string, { id: string; shiftId: string }> = {};

  for (const u of usersInput) {
    const platformRole = u.email === "admin@company.local" ? PlatformRole.SUPER_ADMIN : PlatformRole.USER;
    const orgRole =
      u.role === UserRole.ADMIN
        ? OrganizationRole.ORG_ADMIN
        : u.role === UserRole.HR_MANAGER
          ? OrganizationRole.HR_MANAGER
          : OrganizationRole.EMPLOYEE;

    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { role: u.role, platformRole, isActive: true, deactivatedAt: null },
      create: {
        email: u.email,
        passwordHash,
        platformRole,
        role: u.role,
        isActive: true,
      },
    });

    const membership = await prisma.organizationMembership.upsert({
      where: {
        userId_organizationId: { userId: user.id, organizationId },
      },
      update: { role: orgRole, isActive: true, isDefault: true },
      create: {
        organizationId,
        userId: user.id,
        role: orgRole,
        isActive: true,
        isDefault: true,
      },
    });

    const profile = await prisma.employeeProfile.upsert({
      where: { organizationId_userId: { organizationId, userId: user.id } },
      update: {
        membershipId: membership.id,
        fullName: u.fullName,
        phone: u.phone,
        departmentId: departments[u.deptCode].id,
        designationId: designations[u.desigTitle].id,
        defaultShiftId: shifts[u.shiftCode].id,
        isActive: true,
        employmentStatus: EmploymentStatus.ACTIVE,
      },
      create: {
        organizationId,
        membershipId: membership.id,
        userId: user.id,
        employeeCode: u.employeeCode,
        fullName: u.fullName,
        phone: u.phone,
        departmentId: departments[u.deptCode].id,
        designationId: designations[u.desigTitle].id,
        defaultShiftId: shifts[u.shiftCode].id,
        joinDate: new Date("2025-01-15T00:00:00.000Z"),
        employmentStatus: EmploymentStatus.ACTIVE,
        isActive: true,
      },
    });
    employeesByCode[u.employeeCode] = { id: profile.id, userId: user.id, shiftCode: u.shiftCode };
    employeesByShortName[u.shortKey] = { id: profile.id, shiftId: shifts[u.shiftCode].id };
  }

  // 6. Holidays
  const holidayDates = [
    { title: "Victory Day", date: "2026-12-16", description: "National Holiday in Bangladesh" },
    { title: "Christmas Day", date: "2026-12-25", description: "Public Holiday" },
  ];
  for (const h of holidayDates) {
    const hDate = new Date(`${h.date}T00:00:00.000Z`);
    await prisma.holiday.upsert({
      where: { organizationId_holidayDate: { organizationId, holidayDate: hDate } },
      update: { title: h.title, description: h.description },
      create: {
        organizationId,
        title: h.title,
        holidayDate: hDate,
        description: h.description,
      },
    });
  }

  // 7. Exact Slot-Based Rosters (-3 days to +10 days around today)
  const adminUserId = employeesByCode["EMP-1001"].userId;
  await prisma.employeeRoster.deleteMany({ where: { organizationId } });

  const rosterRows: Array<{
    organizationId: string;
    employeeId: string;
    shiftId: string;
    rosterDate: Date;
    startTime: string;
    endTime: string;
    status: RosterStatus;
    createdById: string;
  }> = [];

  for (let offset = -3; offset <= 10; offset++) {
    const d = dhakaDateParts(offset);
    const dow = d.dayOfWeek;
    if (dow === 5) {
      // Friday is Off Day
      continue;
    }

    const daySlots = WEEKLY_SLOT_ASSIGNMENTS[dow] ?? {};
    for (const [slotIdxStr, names] of Object.entries(daySlots)) {
      const slot = OFFICE_TIME_SLOTS[Number(slotIdxStr)];
      if (!slot) continue;
      for (const name of names) {
        const emp = employeesByShortName[name];
        if (!emp) continue;
        rosterRows.push({
          organizationId,
          employeeId: emp.id,
          shiftId: emp.shiftId,
          rosterDate: d.dateObj,
          startTime: slot.startTime,
          endTime: slot.endTime,
          status: RosterStatus.SCHEDULED,
          createdById: adminUserId,
        });
      }
    }

    // Arif Hossain (EMP-1003) attending office time slots
    const arifSlots = ARIF_SLOTS_BY_DOW[dow] ?? [];
    const arifEmp = employeesByShortName["Arif"];
    if (arifEmp) {
      for (const idx of arifSlots) {
        const slot = OFFICE_TIME_SLOTS[idx];
        if (!slot) continue;
        rosterRows.push({
          organizationId,
          employeeId: arifEmp.id,
          shiftId: arifEmp.shiftId,
          rosterDate: d.dateObj,
          startTime: slot.startTime,
          endTime: slot.endTime,
          status: RosterStatus.SCHEDULED,
          createdById: adminUserId,
        });
      }
    }
  }

  if (rosterRows.length > 0) {
    await prisma.employeeRoster.createMany({
      data: rosterRows,
      skipDuplicates: true,
    });
  }

  // 8. Sample historical attendance (-2 and -1 days) and partial today attendance for team
  const yesterday = dhakaDateParts(-1);
  const twoDaysAgo = dhakaDateParts(-2);
  const today = dhakaDateParts(0);

  for (const dayInfo of [twoDaysAgo, yesterday]) {
    for (const [code, emp] of Object.entries(employeesByCode)) {
      const shift = shifts[emp.shiftCode];
      const isLate = code === "EMP-1005";
      const checkInAt = dhakaTimestamp(dayInfo.iso, isLate ? "09:45" : shift.startTime);
      const checkOutAt = dhakaTimestamp(dayInfo.iso, shift.endTime);
      const duration = Math.round((checkOutAt.getTime() - checkInAt.getTime()) / 60000);

      await prisma.attendance.upsert({
        where: {
          employeeId_attendanceDate: {
            employeeId: emp.id,
            attendanceDate: dayInfo.dateObj,
          },
        },
        update: {},
        create: {
          organizationId,
          employeeId: emp.id,
          shiftId: shift.id,
          attendanceDate: dayInfo.dateObj,
          scheduledStartTime: shift.startTime,
          scheduledEndTime: shift.endTime,
          checkInAt,
          checkOutAt,
          workDurationMinutes: duration,
          lateMinutes: isLate ? 45 : 0,
          isLate,
          status: AttendanceStatus.CHECKED_OUT,
        },
      });
    }
  }

  // Today: EMP-1004 (Farhan) checked in, EMP-1003 (Arif Hossain) not checked in yet
  await prisma.attendance.upsert({
    where: {
      employeeId_attendanceDate: {
        employeeId: employeesByCode["EMP-1004"].id,
        attendanceDate: today.dateObj,
      },
    },
    update: {},
    create: {
      organizationId,
      employeeId: employeesByCode["EMP-1004"].id,
      shiftId: shifts["REG"].id,
      attendanceDate: today.dateObj,
      scheduledStartTime: "09:00",
      scheduledEndTime: "18:00",
      checkInAt: dhakaTimestamp(today.iso, "09:04"),
      status: AttendanceStatus.CHECKED_IN,
    },
  });

  // 9. Sample Work Report & Activities for yesterday
  const emp3 = employeesByCode["EMP-1003"];
  const yesterdayReport = await prisma.workReport.upsert({
    where: {
      employeeId_reportDate: {
        employeeId: emp3.id,
        reportDate: yesterday.dateObj,
      },
    },
    update: {},
    create: {
      organizationId,
      employeeId: emp3.id,
      reportDate: yesterday.dateObj,
      summary: "Completed API security audit and database indexing review.",
      totalMinutesSpent: 420,
      completionPercentage: 100,
      status: WorkReportStatus.SUBMITTED,
      submittedAt: dhakaTimestamp(yesterday.iso, "17:45"),
      submissionDeadlineAt: dhakaTimestamp(yesterday.iso, "23:59"),
    },
  });

  const existingActs = await prisma.workActivity.count({ where: { workReportId: yesterdayReport.id } });
  if (existingActs === 0) {
    await prisma.workActivity.createMany({
      data: [
        {
          organizationId,
          workReportId: yesterdayReport.id,
          employeeId: emp3.id,
          activityDate: yesterday.dateObj,
          title: "REST API Rate Limiting & JWT Verification",
          description: "Implemented per-IP sliding window rate limiter on auth endpoints and verified token expiry.",
          departmentOrProject: "Core Platform",
          taskCategory: "Backend Security",
          status: WorkTaskStatus.COMPLETED,
          priority: WorkPriority.HIGH,
          timeSpentMinutes: 240,
          completionPercentage: 100,
        },
        {
          organizationId,
          workReportId: yesterdayReport.id,
          employeeId: emp3.id,
          activityDate: yesterday.dateObj,
          title: "Prisma Query Optimization",
          description: "Added composite indexes on roster and attendance tables for fast daily queries.",
          departmentOrProject: "Core Platform",
          taskCategory: "Database",
          status: WorkTaskStatus.COMPLETED,
          priority: WorkPriority.MEDIUM,
          timeSpentMinutes: 180,
          completionPercentage: 100,
        },
      ],
    });
  }

  // 10. Sample Pending Attendance Correction Request (for EMP-1005 Bindu)
  const emp5 = employeesByCode["EMP-1005"];
  const emp5Att = await prisma.attendance.findUnique({
    where: {
      employeeId_attendanceDate: {
        employeeId: emp5.id,
        attendanceDate: yesterday.dateObj,
      },
    },
  });
  const existingCorr = await prisma.attendanceCorrectionRequest.count({
    where: { organizationId, employeeId: emp5.id, requestedDate: yesterday.dateObj },
  });
  if (existingCorr === 0 && emp5Att) {
    await prisma.attendanceCorrectionRequest.create({
      data: {
        organizationId,
        attendanceId: emp5Att.id,
        employeeId: emp5.id,
        requestedDate: yesterday.dateObj,
        correctionType: "CHECK_IN",
        requestedCheckInAt: dhakaTimestamp(yesterday.iso, "09:00"),
        originalCheckInAt: emp5Att.checkInAt,
        originalCheckOutAt: emp5Att.checkOutAt,
        originalStatus: emp5Att.status,
        reason: "Badge scanner temporarily offline at lobby desk",
        supportingNote: "Confirmed arrival with building security log #412.",
        status: RequestStatus.PENDING,
      },
    });
  }

  // 11. Sample Notification for EMP-1003
  const notifCount = await prisma.notification.count({
    where: { organizationId, userId: emp3.userId },
  });
  if (notifCount === 0) {
    await prisma.notification.create({
      data: {
        organizationId,
        userId: emp3.userId,
        title: "Welcome to OfficeSync",
        body: "Check your daily attending slots in the Roster tab and submit your daily work update before 11:59 PM.",
        type: "SYSTEM",
      },
    });
  }

  console.log("Seed completed successfully.");
  console.log("Development accounts (password:", devPassword, "):");
  console.log("  Admin:      admin@company.local");
  console.log("  HR Manager: hr@company.local");
  console.log("  Employee:   employee@company.local (Arif Hossain)");
  console.log("  Team:       farhan@company.local, bindu@company.local, elma@company.local, etc.");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
