import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { evaluateCheckInLateness } from "../src/lib/policy";

const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3099";
const DEV_PASSWORD = process.env.DEV_SEED_PASSWORD || "DevPass@2026!";
const prisma = new PrismaClient();

async function api<T = unknown>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; json: { success: boolean; data: T; error?: { code: string; message: string } }; text: string }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: options.method || "GET",
    headers: {
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json = { success: false, data: null as T };
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON (e.g., CSV)
  }
  return { status: res.status, json, text };
}

async function run() {
  console.log(`Running integration tests against ${BASE_URL}...`);

  // 0. Health & Unauthorized Access
  const health = await api("/api/health");
  assert.equal(health.status, 200, "Health endpoint should return 200");
  assert.equal(health.json.success, true);

  const unauth = await api("/api/auth/me");
  assert.equal(unauth.status, 401, "Unauthenticated /api/auth/me must return 401");
  console.log("✓ Health check & unauthorized API access (401)");

  // 1. Invalid login
  const badLogin = await api("/api/auth/login", {
    method: "POST",
    body: { email: "employee@company.local", password: "WrongPassword123!" },
  });
  assert.equal(badLogin.status, 401, "Invalid password must return 401");
  console.log("✓ Invalid login rejected (401)");

  // 2. Employee & Admin login
  const empLogin = await api<{ accessToken: string; refreshToken: string; user: { id: string; employee: { id: string } } }>(
    "/api/auth/login",
    {
      method: "POST",
      body: { email: "employee@company.local", password: DEV_PASSWORD },
    },
  );
  assert.equal(empLogin.status, 200, "Employee login must succeed");
  const empToken = empLogin.json.data.accessToken;
  const empRefresh = empLogin.json.data.refreshToken;
  const empProfileId = empLogin.json.data.user.employee.id;

  const adminLogin = await api<{ accessToken: string; user: { id: string } }>("/api/auth/login", {
    method: "POST",
    body: { email: "admin@company.local", password: DEV_PASSWORD },
  });
  assert.equal(adminLogin.status, 200, "Admin login must succeed");
  const adminToken = adminLogin.json.data.accessToken;
  console.log("✓ Employee & Admin login");

  // 3. Employee permission restrictions
  const empAdminDash = await api("/api/admin/dashboard", { token: empToken });
  assert.equal(empAdminDash.status, 403, "Employee cannot access admin dashboard");

  const empAllAtt = await api("/api/attendance", { token: empToken });
  assert.equal(empAllAtt.status, 403, "Employee cannot list all attendance records");

  const empCreateRoster = await api("/api/roster", {
    method: "POST",
    token: empToken,
    body: { employeeId: empProfileId, shiftId: "invalid", rosterDate: "2026-12-20" },
  });
  assert.equal(empCreateRoster.status, 403, "Employee cannot create roster");

  // Employee cannot view another employee's confidential attendance record
  const otherAtt = await prisma.attendance.findFirst({
    where: { employee: { employeeCode: "EMP-1004" } },
  });
  if (otherAtt) {
    const forbiddenAtt = await api(`/api/attendance/${otherAtt.id}`, { token: empToken });
    assert.equal(forbiddenAtt.status, 403, "Employee cannot view peer attendance record");
  }
  console.log("✓ Employee permission restrictions (403)");

  // 4. Late attendance calculation unit check (Asia/Dhaka)
  const onTimeCheck = evaluateCheckInLateness({
    checkInAt: new Date("2026-12-04T09:10:00+06:00"),
    attendanceIsoDate: "2026-12-04",
    scheduledStartTime: "09:00",
    graceMinutes: 15,
    lateThresholdMinutes: 15,
    timezone: "Asia/Dhaka",
  });
  assert.equal(onTimeCheck.isLate, false, "09:10 within 15m grace should not be late");

  const lateCheck = evaluateCheckInLateness({
    checkInAt: new Date("2026-12-04T09:26:00+06:00"),
    attendanceIsoDate: "2026-12-04",
    scheduledStartTime: "09:00",
    graceMinutes: 15,
    lateThresholdMinutes: 15,
    timezone: "Asia/Dhaka",
  });
  assert.equal(lateCheck.isLate, true, "09:26 past 15m grace should be late");
  assert.equal(lateCheck.lateMinutes, 26);
  console.log("✓ Late attendance calculation (Asia/Dhaka)");

  // 5. Check-out before check-in prevention (use EMP-1005 Bindu who hasn't checked in today)
  const emp5Login = await api<{ accessToken: string }>("/api/auth/login", {
    method: "POST",
    body: { email: "bindu@company.local", password: DEV_PASSWORD },
  });
  assert.equal(emp5Login.status, 200);
  const preCheckOut = await api("/api/attendance/check-out", {
    method: "POST",
    token: emp5Login.json.data.accessToken,
    body: {},
  });
  assert.equal(preCheckOut.status, 400, "Check-out before check-in must fail");

  // 6. Employee check-in + duplicate check-in prevention
  const checkIn = await api<{ confirmation: { status: string } }>("/api/attendance/check-in", {
    method: "POST",
    token: empToken,
    body: {},
  });
  assert.equal(checkIn.status, 200, "First check-in must succeed");

  const dupCheckIn = await api("/api/attendance/check-in", {
    method: "POST",
    token: empToken,
    body: {},
  });
  assert.equal(dupCheckIn.status, 409, "Duplicate check-in must be prevented (409)");

  // 7. Employee check-out + duplicate check-out prevention
  const checkOut = await api<{ summary: { status: string } }>("/api/attendance/check-out", {
    method: "POST",
    token: empToken,
    body: {},
  });
  assert.equal(checkOut.status, 200, "Check-out after check-in must succeed");
  assert.equal(checkOut.json.data.summary.status, "CHECKED_OUT");

  const dupCheckOut = await api("/api/attendance/check-out", {
    method: "POST",
    token: empToken,
    body: {},
  });
  assert.equal(dupCheckOut.status, 409, "Duplicate check-out must be prevented (409)");

  // 8. Attendance history
  const hist = await api<{ summary: { presentDays: number }; records: unknown[] }>(
    "/api/attendance/me",
    { token: empToken },
  );
  assert.equal(hist.status, 200);
  assert.ok(hist.json.data.summary.presentDays >= 1);
  assert.ok(hist.json.data.records.length >= 1);
  console.log("✓ Check-in, duplicate prevention, check-out, and attendance history");

  // 9. Roster creation, conflict prevention & update
  const meta = await api<{ shifts: Array<{ id: string }> }>("/api/meta", { token: adminToken });
  const shiftId = meta.json.data.shifts[0].id;
  const futureDate = "2026-12-28";

  // Clean up if re-running tests
  await prisma.employeeRoster.deleteMany({
    where: { employeeId: empProfileId, rosterDate: new Date(`${futureDate}T00:00:00.000Z`) },
  });

  const rosterCreate = await api<{ items: Array<{ id: string }> }>("/api/roster", {
    method: "POST",
    token: adminToken,
    body: {
      employeeId: empProfileId,
      shiftId,
      rosterDate: futureDate,
      startTime: "09:00",
      endTime: "09:30",
      status: "SCHEDULED",
    },
  });
  assert.equal(rosterCreate.status, 201, "Roster creation should succeed");
  const rosterId = rosterCreate.json.data.items[0].id;

  const rosterDup = await api("/api/roster", {
    method: "POST",
    token: adminToken,
    body: {
      employeeId: empProfileId,
      shiftId,
      rosterDate: futureDate,
      startTime: "09:00",
      endTime: "09:30",
      status: "SCHEDULED",
    },
  });
  assert.equal(rosterDup.status, 409, "Conflicting roster assignment must return 409");

  const rosterUpdate = await api<{ notes: string }>(`/api/roster/${rosterId}`, {
    method: "PATCH",
    token: adminToken,
    body: { notes: "Updated via integration test" },
  });
  assert.equal(rosterUpdate.status, 200);
  assert.equal(rosterUpdate.json.data.notes, "Updated via integration test");

  const empRosterView = await api<{ items: Array<{ employee: { id: string } }> }>(
    "/api/roster?from=2026-12-05&to=2026-12-10",
    { token: empToken },
  );
  assert.equal(empRosterView.status, 200);
  assert.ok(empRosterView.json.data.items.length >= 1);
  assert.ok(
    empRosterView.json.data.items.every((r) => r.employee.id === empProfileId),
    "Employees must only see their own roster schedule",
  );

  const adminRosterView = await api<{ items: Array<{ employee: { id: string } }> }>(
    "/api/roster?from=2026-12-05&to=2026-12-10",
    { token: adminToken },
  );
  assert.equal(adminRosterView.status, 200);
  const uniqueRosterEmps = new Set(adminRosterView.json.data.items.map((r) => r.employee.id));
  assert.ok(uniqueRosterEmps.size > 1, "Admin must see roster schedules for all employees");
  console.log("✓ Roster creation, conflict prevention, update, and role-scoped visibility");

  // 10. Daily work submission, editing, and admin unlock
  const workAdd = await api<{ activity: { id: string }; report: { id: string } }>(
    "/api/work-activities",
    {
      method: "POST",
      token: empToken,
      body: {
        title: "Integration Test Task",
        description: "Verify daily work report persistence and editing",
        departmentOrProject: "QA",
        taskCategory: "Testing",
        status: "IN_PROGRESS",
        priority: "HIGH",
        timeSpentMinutes: 90,
        completionPercentage: 60,
      },
    },
  );
  assert.equal(workAdd.status, 201);
  const activityId = workAdd.json.data.activity.id;
  const reportId = workAdd.json.data.report.id;

  const workEdit = await api(`/api/work-activities/${activityId}`, {
    method: "PATCH",
    token: empToken,
    body: { status: "COMPLETED", completionPercentage: 100 },
  });
  assert.equal(workEdit.status, 200, "Editing before deadline should succeed");

  const workSubmit = await api("/api/work-reports/submit", {
    method: "POST",
    token: empToken,
    body: { summary: "Completed daily integration testing" },
  });
  assert.equal(workSubmit.status, 200);

  const workUnlock = await api(`/api/work-reports/${reportId}/unlock`, {
    method: "PATCH",
    token: adminToken,
  });
  assert.equal(workUnlock.status, 200);
  console.log("✓ Daily work submission, editing, and admin unlock");

  // 11. Attendance correction request + Admin approval & rejection + original snapshot preservation
  const corrCreate1 = await api<{ id: string }>("/api/attendance/correction", {
    method: "POST",
    token: empToken,
    body: {
      requestedDate: new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10),
      correctionType: "BOTH",
      requestedCheckInTime: "09:02",
      requestedCheckOutTime: "18:02",
      reason: "Testing correction approval audit trail",
      supportingNote: "Security desk log",
    },
  });
  assert.equal(corrCreate1.status, 201);

  const corrApprove = await api<{ attendance: { hasCorrection: boolean; originalCheckInAt: string | null } }>(
    `/api/attendance/correction/${corrCreate1.json.data.id}`,
    {
      method: "PATCH",
      token: adminToken,
      body: { status: "APPROVED", reviewNote: "Approved by test" },
    },
  );
  assert.equal(corrApprove.status, 200);
  assert.equal(corrApprove.json.data.attendance.hasCorrection, true);
  assert.ok(corrApprove.json.data.attendance.originalCheckInAt, "Original check-in must be preserved");

  const corrCreate2 = await api<{ id: string }>("/api/attendance/correction", {
    method: "POST",
    token: empToken,
    body: {
      requestedDate: new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10),
      correctionType: "CHECK_OUT",
      requestedCheckOutTime: "18:05",
      reason: "Testing correction rejection path",
    },
  });
  assert.equal(corrCreate2.status, 201);

  const corrReject = await api(`/api/attendance/correction/${corrCreate2.json.data.id}`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "REJECTED", reviewNote: "Not verified" },
  });
  assert.equal(corrReject.status, 200);
  console.log("✓ Attendance correction request, admin approval/rejection & audit preservation");

  // 12. Deactivated employee cannot log in
  const emp4 = await prisma.employeeProfile.findFirstOrThrow({
    where: { employeeCode: "EMP-1004", deletedAt: null },
  });
  const deact = await api(`/api/employees/${emp4.id}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { isActive: false },
  });
  assert.equal(deact.status, 200);

  const deactLogin = await api("/api/auth/login", {
    method: "POST",
    body: { email: "farhan@company.local", password: DEV_PASSWORD },
  });
  assert.equal(deactLogin.status, 401, "Deactivated employee must not be able to log in");

  // Reactivate EMP-1004
  await api(`/api/employees/${emp4.id}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { isActive: true },
  });
  console.log("✓ Deactivated employee login blocked & reactivation");

  // 12b. Create & Delete temporary employee + verify employee cannot delete
  const meta2 = await api<{
    departments: Array<{ id: string }>;
    designations: Array<{ id: string }>;
  }>("/api/meta", { token: adminToken });
  const tempEmp = await api<{ id: string }>("/api/employees", {
    method: "POST",
    token: adminToken,
    body: {
      email: "temp.delete.test@company.local",
      password: DEV_PASSWORD,
      role: "EMPLOYEE",
      employeeCode: "EMP-9999",
      fullName: "Temp Delete Test",
      departmentId: meta2.json.data.departments[0].id,
      designationId: meta2.json.data.designations[0].id,
      joinDate: "2026-12-01",
    },
  });
  assert.equal(tempEmp.status, 201);

  const empForbiddenDel = await api(`/api/employees/${tempEmp.json.data.id}`, {
    method: "DELETE",
    token: empToken,
  });
  assert.equal(empForbiddenDel.status, 403, "Employee cannot delete accounts");

  const adminDel = await api<{ deleted: boolean }>(`/api/employees/${tempEmp.json.data.id}`, {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(adminDel.status, 200);
  assert.equal(adminDel.json.data.deleted, true);

  const afterDelGet = await api(`/api/employees/${tempEmp.json.data.id}`, { token: adminToken });
  assert.equal(afterDelGet.status, 404, "Deleted employee should no longer appear");
  console.log("✓ Employee deletion & RBAC protection");

  // 12c. Create, update, and delete Department
  const deptCreate = await api<{ id: string; code: string }>("/api/departments", {
    method: "POST",
    token: adminToken,
    body: { name: "QA Temp Dept", code: "QAT", description: "Temporary test department" },
  });
  assert.equal(deptCreate.status, 201);

  const deptUpdate = await api<{ name: string; code: string }>(
    `/api/departments/${deptCreate.json.data.id}`,
    {
      method: "PATCH",
      token: adminToken,
      body: { name: "QA Updated Dept", code: "QAU" },
    },
  );
  assert.equal(deptUpdate.status, 200);
  assert.equal(deptUpdate.json.data.name, "QA Updated Dept");

  const deptDelete = await api<{ deleted: boolean }>(
    `/api/departments/${deptCreate.json.data.id}`,
    {
      method: "DELETE",
      token: adminToken,
    },
  );
  assert.equal(deptDelete.status, 200);
  assert.equal(deptDelete.json.data.deleted, true);
  console.log("✓ Department create, edit/update, and delete");

  // 13. Token refresh & persistence verification
  const refresh = await api<{ accessToken: string }>("/api/auth/refresh", {
    method: "POST",
    body: { refreshToken: empRefresh },
  });
  assert.equal(refresh.status, 200, "Refresh token rotation must succeed");

  const meAfterRefresh = await api("/api/auth/me", {
    token: refresh.json.data.accessToken,
  });
  assert.equal(meAfterRefresh.status, 200);

  // 14. CSV Exports
  const attCsv = await api("/api/attendance?format=csv", { token: adminToken });
  assert.equal(attCsv.status, 200);
  assert.ok(attCsv.text.includes("Employee ID,Employee Name"), "Attendance CSV header expected");

  const workCsv = await api("/api/work-reports?format=csv", { token: adminToken });
  assert.equal(workCsv.status, 200);
  assert.ok(workCsv.text.includes("Report Status"), "Work reports CSV header expected");
  console.log("✓ Refresh token persistence & CSV exports");

  console.log("\nALL INTEGRATION TESTS PASSED SUCCESSFULLY!");
}

run()
  .catch((err) => {
    console.error("Integration test failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
