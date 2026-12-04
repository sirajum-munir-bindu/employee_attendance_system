# WorkPulse REST API Documentation

Base URL (local): `http://localhost:3000`  
Base URL (production): `https://api.yourcompany.com`

## Standard Response Envelope

All JSON endpoints return:

```json
{
  "success": true,
  "data": {},
  "meta": { "page": 1, "limit": 20, "total": 45, "totalPages": 3 }
}
```

Errors return:

```json
{
  "success": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Authentication required",
    "details": {}
  }
}
```

## Authentication

Mobile clients pass `Authorization: Bearer <accessToken>`.  
Web Admin Dashboard clients receive `HttpOnly` cookies (`wp_access_token`, `wp_refresh_token`).

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Database & service health check |
| `POST` | `/api/auth/login` | Public (Rate-limited) | Email/password login; returns access & refresh tokens |
| `POST` | `/api/auth/refresh` | Public (Rate-limited) | Rotates refresh token and issues new access token |
| `POST` | `/api/auth/logout` | Optional | Revokes refresh token and clears cookies |
| `GET` | `/api/auth/me` | Authenticated | Current user, employee profile, and active policy summary |
| `POST` | `/api/auth/change-password` | Authenticated | Update current user's password |

## Reference Data

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/meta` | Authenticated | Active departments, designations, shifts, and policy |
| `GET` | `/api/departments` | Authenticated | List departments |
| `POST` | `/api/departments` | Admin / HR | Create department |
| `PATCH` | `/api/departments/:id` | Admin / HR | Update department name, code, description, or active flag |
| `DELETE` | `/api/departments/:id` | Admin / HR | Delete department (blocked with `409` if active employees remain) |
| `GET` | `/api/designations` | Authenticated | List designations |
| `POST` | `/api/designations` | Admin / HR | Create designation |
| `GET` | `/api/shifts` | Authenticated | List shifts |
| `POST` | `/api/shifts` | Admin / HR | Create shift |

## Employees

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/employees` | Authenticated | Paginated directory (`search`, `departmentId`, `isActive`, `sortBy`, `sortOrder`, `?format=xlsx` for Admin). Employees receive non-confidential summary fields only. |
| `GET` | `/api/employees/me` | Employee | Full profile + annual/casual/sick leave balance |
| `GET` | `/api/employees/:id` | Authenticated | Employee details (confidential fields restricted to Admin/HR or self) |
| `POST` | `/api/employees` | Admin / HR | Create employee account and profile |
| `PATCH` | `/api/employees/:id` | Admin / HR | Update employee profile, department, designation, role, or default shift |
| `PATCH` | `/api/employees/:id/status` | Admin / HR | Activate or deactivate employee; revokes active refresh tokens on deactivation |
| `DELETE` | `/api/employees/:id` | Admin / HR | Delete employee from directory (hard-deletes if no history; soft-deletes & preserves attendance/work records if history exists) |

## Roster & Schedules

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/roster` | Authenticated | Daily/weekly/monthly roster (`date`, `from`, `to`, `departmentId`, `shiftId`, `search`, `status`, `?format=xlsx` for Admin). `ADMIN`/`HR_MANAGER` see all employees; `EMPLOYEE` sees only their own schedule. |
| `GET` | `/api/roster/me` | Employee | Current employee's upcoming schedule |
| `POST` | `/api/roster` | Admin / HR | Assign single or multi-day roster (`rosterDate` or `rosterDates`); rejects duplicate dates or approved leave conflicts (`409`) |
| `PATCH` | `/api/roster/:id` | Admin / HR | Update shift, override hours, or status |
| `DELETE` | `/api/roster/:id` | Admin / HR | Remove roster entry if no attendance check-in exists |

## Attendance & Corrections

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/attendance/check-in` | Employee | Server-timestamped UTC check-in; evaluates `Asia/Dhaka` lateness against shift/policy; blocks duplicate or leave-day check-ins |
| `POST` | `/api/attendance/check-out` | Employee | Server-timestamped UTC check-out; computes duration; prevents duplicate check-outs or check-out before check-in |
| `GET` | `/api/attendance/me` | Employee | Today's status, monthly summary (`presentDays`, `lateDays`, `absentDays`, `leaveDays`), calendar map, and daily log (`?month=YYYY-MM`) |
| `GET` | `/api/attendance` | Admin / HR | All attendance records (`date`, `from`, `to`, `departmentId`, `employeeId`, `status`, `search`, `?format=xlsx` or `?format=csv`) |
| `GET` | `/api/attendance/:id` | Owner or Admin | Single attendance record with correction history |
| `DELETE` | `/api/attendance/:id` | Admin / HR | Delete attendance record and log `ATTENDANCE_DELETED` in `AuditLog` |
| `GET` | `/api/attendance/correction` | Authenticated | Admin sees all (`?format=xlsx` supported); employee sees own (`?status=PENDING\|APPROVED\|REJECTED`) |
| `POST` | `/api/attendance/correction` | Employee | Submit correction request; snapshots original attendance values |
| `PATCH` | `/api/attendance/correction/:id` | Admin / HR | Approve or reject correction request; preserves original attendance fields and writes `AuditLog` |

## Daily Work Updates & Reports

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/work-activities` | Employee | Add daily work activity; enforces deadline & submission lock unless unlocked |
| `GET` | `/api/work-activities/me` | Employee | List own activities (`?date=YYYY-MM-DD` or `?all=true`) |
| `PATCH` | `/api/work-activities/:id` | Owner | Update activity before deadline/lock |
| `DELETE` | `/api/work-activities/:id` | Owner | Delete activity before deadline/lock |
| `POST` | `/api/work-reports/submit` | Employee | Submit daily work report summary |
| `GET` | `/api/work-reports/me` | Employee | Current & recent daily work reports |
| `GET` | `/api/work-reports` | Admin / HR | Filter all reports (`date`, `from`, `to`, `departmentId`, `employeeId`, `project`, `status`, `?format=xlsx` or `?format=csv`) |
| `PATCH` | `/api/work-reports/:id/unlock` | Admin / HR | Unlock report so employee can edit |
| `PATCH` | `/api/work-reports/:id/lock` | Admin / HR | Lock report so employee cannot edit |
| `DELETE` | `/api/work-reports/:id` | Admin / HR | Delete a work report and its activities (`AuditLog` recorded) |

## Admin, Policy, Holidays, Leaves & Notifications

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/admin/dashboard` | Admin / HR | Daily KPIs, department breakdown, work summary, recent activity, pending corrections |
| `GET` | `/api/admin/audit-logs` | Admin / HR | Paginated administrative and security audit log (`?format=xlsx` supported) |
| `GET` | `/api/policy` | Authenticated | Active attendance & leave policy |
| `PATCH` | `/api/policy` | Admin / HR | Update office hours, grace period, late threshold, report deadline, leave quotas |
| `GET` | `/api/holidays` | Authenticated | List office holidays |
| `POST` | `/api/holidays` | Admin / HR | Create holiday |
| `DELETE` | `/api/holidays/:id` | Admin / HR | Delete holiday |
| `GET` | `/api/leaves` | Authenticated | Admin lists all (`?format=xlsx` supported); employee lists own (`?mine=true`) |
| `POST` | `/api/leaves` | Employee | Submit leave request |
| `PATCH` | `/api/leaves/:id` | Admin / HR | Approve/reject leave request; updates roster & attendance to `ON_LEAVE` |
| `GET` | `/api/notifications` | Authenticated | User's notifications and unread count |
| `PATCH` | `/api/notifications` | Authenticated | Mark notification(s) read |
