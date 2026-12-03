import {
  AttendanceStatus,
  EmploymentStatus,
  PrismaClient,
  RequestStatus,
  RosterStatus,
  UserRole,
  WorkPriority,
  WorkReportStatus,
  WorkTaskStatus,
} from "@prisma/client";
import bcrypt from "bcryptjs";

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

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEV_SEED !== "true") {
    throw new Error("Refusing to run development seed in production without ALLOW_DEV_SEED=true");
  }

  console.log("Seeding development database...");

  // 1. Attendance Policy
  const existingPolicy = await prisma.attendancePolicy.findFirst({ where: { isActive: true } });
  if (!existingPolicy) {
    await prisma.attendancePolicy.create({
      data: {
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
        weekendDays: [5, 6], // Friday, Saturday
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
      where: { code: d.code },
      update: d,
      create: d,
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
      where: { title: ds.title },
      update: ds,
      create: ds,
    });
  }

  // 4. Shifts
  const shiftData = [
    {
      name: "Regular Office Shift",
      code: "REG",
      startTime: "09:00",
      endTime: "18:00",
      graceMinutes: 15,
      lateThresholdMinutes: 15,
      minimumWorkMinutes: 480,
      isDefault: true,
    },
    {
      name: "Early Morning Shift",
      code: "MORN",
      startTime: "08:00",
      endTime: "17:00",
      graceMinutes: 15,
      lateThresholdMinutes: 15,
      minimumWorkMinutes: 480,
      isDefault: false,
    },
    {
      name: "Mid-Day Support Shift",
      code: "MID",
      startTime: "11:00",
      endTime: "20:00",
      graceMinutes: 15,
      lateThresholdMinutes: 15,
      minimumWorkMinutes: 480,
      isDefault: false,
    },
  ];
  const shifts: Record<string, { id: string; startTime: string; endTime: string }> = {};
  for (const s of shiftData) {
    shifts[s.code] = await prisma.shift.upsert({
      where: { code: s.code },
      update: s,
      create: s,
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
      phone: "+8801700001003",
      deptCode: "ENG",
      desigTitle: "Senior Software Engineer",
      shiftCode: "REG",
    },
    {
      email: "farhana@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1004",
      fullName: "Farhana Akter",
      phone: "+8801700001004",
      deptCode: "PRD",
      desigTitle: "Product Designer",
      shiftCode: "MORN",
    },
    {
      email: "rafiq@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1005",
      fullName: "Rafiqul Islam",
      phone: "+8801700001005",
      deptCode: "OPS",
      desigTitle: "Operations Executive",
      shiftCode: "MID",
    },
    {
      email: "sadia@company.local",
      role: UserRole.EMPLOYEE,
      employeeCode: "EMP-1006",
      fullName: "Sadia Chowdhury",
      phone: "+8801700001006",
      deptCode: "ENG",
      desigTitle: "Software Engineer",
      shiftCode: "REG",
    },
  ];

  const employees: Record<string, { id: string; userId: string; shiftCode: string }> = {};
  for (const u of usersInput) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { role: u.role, isActive: true, deactivatedAt: null },
      create: {
        email: u.email,
        passwordHash,
        role: u.role,
        isActive: true,
      },
    });

    const profile = await prisma.employeeProfile.upsert({
      where: { userId: user.id },
      update: {
        fullName: u.fullName,
        phone: u.phone,
        departmentId: departments[u.deptCode].id,
        designationId: designations[u.desigTitle].id,
        defaultShiftId: shifts[u.shiftCode].id,
        isActive: true,
        employmentStatus: EmploymentStatus.ACTIVE,
      },
      create: {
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
    employees[u.employeeCode] = { id: profile.id, userId: user.id, shiftCode: u.shiftCode };
  }

  // 6. Holidays
  const holidayDates = [
    { title: "Victory Day", date: "2026-12-16", description: "National Holiday in Bangladesh" },
    { title: "Christmas Day", date: "2026-12-25", description: "Public Holiday" },
  ];
  for (const h of holidayDates) {
    await prisma.holiday.upsert({
      where: { holidayDate: new Date(`${h.date}T00:00:00.000Z`) },
      update: { title: h.title, description: h.description },
      create: {
        title: h.title,
        holidayDate: new Date(`${h.date}T00:00:00.000Z`),
        description: h.description,
      },
    });
  }

  // 7. Rosters for -3 days to +5 days around today
  const adminUserId = employees["EMP-1001"].userId;
  for (let offset = -3; offset <= 5; offset++) {
    const d = dhakaDateParts(offset);
    const isWeekend = d.dayOfWeek === 5 || d.dayOfWeek === 6;

    for (const [code, emp] of Object.entries(employees)) {
      const shift = shifts[emp.shiftCode];
      const status =
        code === "EMP-1006" && offset === 0
          ? RosterStatus.ON_LEAVE
          : isWeekend
            ? RosterStatus.OFF_DAY
            : RosterStatus.SCHEDULED;

      await prisma.employeeRoster.upsert({
        where: {
          employeeId_rosterDate: {
            employeeId: emp.id,
            rosterDate: d.dateObj,
          },
        },
        update: {
          shiftId: shift.id,
          status,
        },
        create: {
          employeeId: emp.id,
          shiftId: shift.id,
          rosterDate: d.dateObj,
          status,
          createdById: adminUserId,
        },
      });
    }
  }

  // 8. Sample historical attendance (-2 and -1 days) and partial today attendance for team
  const yesterday = dhakaDateParts(-1);
  const twoDaysAgo = dhakaDateParts(-2);
  const today = dhakaDateParts(0);

  for (const dayInfo of [twoDaysAgo, yesterday]) {
    for (const [code, emp] of Object.entries(employees)) {
      const shift = shifts[emp.shiftCode];
      const isLate = code === "EMP-1005";
      const checkInAt = dhakaTimestamp(dayInfo.iso, isLate ? "11:25" : shift.startTime);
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
          employeeId: emp.id,
          shiftId: shift.id,
          attendanceDate: dayInfo.dateObj,
          scheduledStartTime: shift.startTime,
          scheduledEndTime: shift.endTime,
          checkInAt,
          checkOutAt,
          workDurationMinutes: duration,
          lateMinutes: isLate ? 25 : 0,
          isLate,
          status: AttendanceStatus.CHECKED_OUT,
        },
      });
    }
  }

  // Today: EMP-1004 checked in, EMP-1006 on leave, EMP-1003 (demo employee) not checked in yet so user can test Check In!
  await prisma.attendance.upsert({
    where: {
      employeeId_attendanceDate: {
        employeeId: employees["EMP-1004"].id,
        attendanceDate: today.dateObj,
      },
    },
    update: {},
    create: {
      employeeId: employees["EMP-1004"].id,
      shiftId: shifts["MORN"].id,
      attendanceDate: today.dateObj,
      scheduledStartTime: "08:00",
      scheduledEndTime: "17:00",
      checkInAt: dhakaTimestamp(today.iso, "08:05"),
      status: AttendanceStatus.CHECKED_IN,
    },
  });

  await prisma.attendance.upsert({
    where: {
      employeeId_attendanceDate: {
        employeeId: employees["EMP-1006"].id,
        attendanceDate: today.dateObj,
      },
    },
    update: {},
    create: {
      employeeId: employees["EMP-1006"].id,
      shiftId: shifts["REG"].id,
      attendanceDate: today.dateObj,
      scheduledStartTime: "09:00",
      scheduledEndTime: "18:00",
      status: AttendanceStatus.ON_LEAVE,
      remarks: "Approved casual leave",
    },
  });

  // 9. Sample Work Report & Activities for yesterday and today
  const emp3 = employees["EMP-1003"];
  const yesterdayReport = await prisma.workReport.upsert({
    where: {
      employeeId_reportDate: {
        employeeId: emp3.id,
        reportDate: yesterday.dateObj,
      },
    },
    update: {},
    create: {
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

  // 10. Sample Pending Attendance Correction Request (for EMP-1005)
  const emp5 = employees["EMP-1005"];
  const emp5Att = await prisma.attendance.findUnique({
    where: {
      employeeId_attendanceDate: {
        employeeId: emp5.id,
        attendanceDate: yesterday.dateObj,
      },
    },
  });
  const existingCorr = await prisma.attendanceCorrectionRequest.count({
    where: { employeeId: emp5.id, requestedDate: yesterday.dateObj },
  });
  if (existingCorr === 0 && emp5Att) {
    await prisma.attendanceCorrectionRequest.create({
      data: {
        attendanceId: emp5Att.id,
        employeeId: emp5.id,
        requestedDate: yesterday.dateObj,
        correctionType: "CHECK_IN",
        requestedCheckInAt: dhakaTimestamp(yesterday.iso, "11:00"),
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
  const notifCount = await prisma.notification.count({ where: { userId: emp3.userId } });
  if (notifCount === 0) {
    await prisma.notification.create({
      data: {
        userId: emp3.userId,
        title: "Welcome to WorkPulse",
        body: "Remember to check in at shift start and submit your daily work update before 11:59 PM.",
        type: "SYSTEM",
      },
    });
  }

  console.log("Seed completed successfully.");
  console.log("Development accounts (password:", devPassword, "):");
  console.log("  Admin:      admin@company.local");
  console.log("  HR Manager: hr@company.local");
  console.log("  Employee:   employee@company.local");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
