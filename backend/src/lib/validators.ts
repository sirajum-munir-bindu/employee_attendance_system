import {
  CorrectionType,
  EmploymentStatus,
  LeaveType,
  RequestStatus,
  RosterStatus,
  UserRole,
  WorkPriority,
  WorkTaskStatus,
} from "@prisma/client";
import { z } from "zod";

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(6, "Password must be at least 6 characters"),
  deviceInfo: z.string().max(200).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10).optional(),
});

export const createEmployeeSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.nativeEnum(UserRole).default(UserRole.EMPLOYEE),
  employeeCode: z.string().trim().min(2).max(32),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional().nullable(),
  avatarUrl: z.string().url().optional().nullable(),
  departmentId: z.string().min(1),
  designationId: z.string().min(1),
  defaultShiftId: z.string().min(1).optional().nullable(),
  joinDate: z.string().regex(isoDateRegex, "joinDate must be YYYY-MM-DD"),
  notes: z.string().max(1000).optional().nullable(),
});

export const updateEmployeeSchema = z.object({
  role: z.nativeEnum(UserRole).optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  avatarUrl: z.string().url().optional().nullable(),
  departmentId: z.string().min(1).optional(),
  designationId: z.string().min(1).optional(),
  defaultShiftId: z.string().min(1).optional().nullable(),
  employmentStatus: z.nativeEnum(EmploymentStatus).optional(),
  notes: z.string().max(1000).optional().nullable(),
});

export const employeeStatusSchema = z.object({
  isActive: z.boolean(),
  employmentStatus: z.nativeEnum(EmploymentStatus).optional(),
});

export const createRosterSchema = z.object({
  employeeId: z.string().min(1),
  shiftId: z.string().min(1),
  rosterDate: z.string().regex(isoDateRegex).optional(),
  rosterDates: z.array(z.string().regex(isoDateRegex)).min(1).max(60).optional(),
  daysOfWeek: z.array(z.coerce.number().int().min(0).max(6)).min(1).max(7).optional(),
  startTime: z.string().regex(hhmmRegex).optional(),
  endTime: z.string().regex(hhmmRegex).optional(),
  slots: z
    .array(
      z.object({
        startTime: z.string().regex(hhmmRegex),
        endTime: z.string().regex(hhmmRegex),
      }),
    )
    .min(1)
    .max(20)
    .optional(),
  customStartTime: z.string().regex(hhmmRegex).optional().nullable(),
  customEndTime: z.string().regex(hhmmRegex).optional().nullable(),
  status: z.nativeEnum(RosterStatus).default(RosterStatus.SCHEDULED),
  notes: z.string().max(500).optional().nullable(),
});

export const updateRosterSchema = z.object({
  shiftId: z.string().min(1).optional(),
  rosterDate: z.string().regex(isoDateRegex).optional(),
  startTime: z.string().regex(hhmmRegex).optional(),
  endTime: z.string().regex(hhmmRegex).optional(),
  customStartTime: z.string().regex(hhmmRegex).optional().nullable(),
  customEndTime: z.string().regex(hhmmRegex).optional().nullable(),
  status: z.nativeEnum(RosterStatus).optional(),
  notes: z.string().max(500).optional().nullable(),
});

export const attendanceCorrectionCreateSchema = z.object({
  requestedDate: z.string().regex(isoDateRegex),
  correctionType: z.nativeEnum(CorrectionType),
  requestedCheckInTime: z.string().regex(hhmmRegex).optional().nullable(),
  requestedCheckOutTime: z.string().regex(hhmmRegex).optional().nullable(),
  reason: z.string().trim().min(5, "Please provide a clear reason").max(500),
  supportingNote: z.string().trim().max(1000).optional().nullable(),
});

export const attendanceCorrectionReviewSchema = z.object({
  status: z.enum([RequestStatus.APPROVED, RequestStatus.REJECTED]),
  reviewNote: z.string().trim().max(500).optional().nullable(),
});

export const workActivityCreateSchema = z.object({
  activityDate: z.string().regex(isoDateRegex).optional(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().min(3).max(2000),
  departmentOrProject: z.string().trim().max(120).optional(),
  taskCategory: z.string().trim().max(80).optional(),
  status: z.nativeEnum(WorkTaskStatus).default(WorkTaskStatus.IN_PROGRESS),
  priority: z.nativeEnum(WorkPriority).optional(),
  timeSpentMinutes: z.coerce.number().int().min(0).max(1440),
  completionPercentage: z.coerce.number().int().min(0).max(100),
  attachmentName: z.string().trim().max(255).optional().nullable(),
  attachmentUrl: z.string().trim().max(1000).optional().nullable(),
});

export const workActivityUpdateSchema = workActivityCreateSchema.partial();

export const workReportSubmitSchema = z.object({
  reportDate: z.string().regex(isoDateRegex).optional(),
  summary: z.string().trim().max(2000).optional().nullable(),
});

export const policyUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  timezone: z.string().min(3).max(64).optional(),
  officeStartTime: z.string().regex(hhmmRegex).optional(),
  officeEndTime: z.string().regex(hhmmRegex).optional(),
  gracePeriodMinutes: z.coerce.number().int().min(0).max(180).optional(),
  lateThresholdMinutes: z.coerce.number().int().min(0).max(180).optional(),
  minimumWorkingMinutes: z.coerce.number().int().min(60).max(960).optional(),
  workReportDeadlineTime: z.string().regex(hhmmRegex).optional(),
  allowCheckInBeforeMinutes: z.coerce.number().int().min(0).max(360).optional(),
  correctionMaxDaysBack: z.coerce.number().int().min(1).max(90).optional(),
  requireCorrectionNote: z.boolean().optional(),
  weekendDays: z.array(z.number().int().min(0).max(6)).optional(),
  annualLeaveQuota: z.coerce.number().int().min(0).max(60).optional(),
  casualLeaveQuota: z.coerce.number().int().min(0).max(60).optional(),
  sickLeaveQuota: z.coerce.number().int().min(0).max(60).optional(),
});

export const holidayCreateSchema = z.object({
  title: z.string().trim().min(2).max(120),
  holidayDate: z.string().regex(isoDateRegex),
  description: z.string().trim().max(500).optional().nullable(),
  isRecurring: z.boolean().optional(),
});

export const leaveCreateSchema = z.object({
  leaveType: z.nativeEnum(LeaveType),
  startDate: z.string().regex(isoDateRegex),
  endDate: z.string().regex(isoDateRegex),
  reason: z.string().trim().min(4).max(500),
});

export const leaveReviewSchema = z.object({
  status: z.enum([RequestStatus.APPROVED, RequestStatus.REJECTED]),
  reviewNote: z.string().trim().max(500).optional().nullable(),
});

export const meetingCreateSchema = z.object({
  meetingDate: z.string().regex(isoDateRegex, "Meeting date must be YYYY-MM-DD"),
  title: z.string().trim().max(140).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  employeeIds: z.array(z.string().min(1)).min(1, "Select at least one employee"),
});

export const meetingUpdateSchema = meetingCreateSchema.partial();
