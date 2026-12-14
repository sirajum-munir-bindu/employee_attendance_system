import {
  CorrectionType,
  EmploymentStatus,
  LeaveType,
  OrganizationRole,
  OrganizationStatus,
  PlatformRole,
  RequestStatus,
  RosterStatus,
  SubscriptionStatus,
  WorkPriority,
  WorkTaskStatus,
} from "@prisma/client";
import { z } from "zod";

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const orgRoleInputSchema = z.enum(["ORG_ADMIN", "ADMIN", "HR_MANAGER", "EMPLOYEE"]);

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(6, "Password must be at least 6 characters"),
  organizationId: z.string().min(1).optional(),
  deviceInfo: z.string().max(200).optional(),
});

export const selectOrganizationSchema = z.object({
  selectionToken: z.string().min(10).optional(),
  organizationId: z.string().min(1, "Organization selection is required"),
  deviceInfo: z.string().max(200).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10).optional(),
});

export const createEmployeeSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: orgRoleInputSchema.default("EMPLOYEE"),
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
  role: orgRoleInputSchema.optional(),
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

export const noticeCreateSchema = z.object({
  title: z.string().trim().min(2, "Notice title is required").max(160),
  content: z.string().trim().min(3, "Notice content is required").max(4000),
  priority: z.enum(["NORMAL", "IMPORTANT", "URGENT"]).default("NORMAL"),
  isPinned: z.boolean().default(false),
});

export const noticeUpdateSchema = noticeCreateSchema.partial();

export const designationCreateSchema = z.object({
  title: z.string().trim().min(2).max(100),
  level: z.coerce.number().int().min(1).max(20).default(1),
});

export const organizationProfileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  logoUrl: z.string().trim().url().optional().nullable().or(z.literal("")),
  email: z.string().trim().email().toLowerCase().optional().nullable().or(z.literal("")),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  industry: z.string().trim().max(120).optional().nullable(),
});

// Super Admin Schemas
export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Organization name is required").max(160),
  logoUrl: z.string().trim().url().optional().nullable().or(z.literal("")),
  email: z.string().trim().email().toLowerCase().optional().nullable().or(z.literal("")),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  industry: z.string().trim().max(120).optional().nullable(),
  status: z.nativeEnum(OrganizationStatus).default(OrganizationStatus.ACTIVE),
  planId: z.string().min(1, "Subscription plan is required"),
  customEmployeeLimit: z.coerce.number().int().min(1).max(100000).optional().nullable(),
  subscriptionStatus: z.nativeEnum(SubscriptionStatus).default(SubscriptionStatus.ACTIVE),
  startDate: z.string().regex(isoDateRegex).optional(),
  expiryDate: z.string().regex(isoDateRegex).optional().nullable(),
  adminEmail: z.string().trim().email("Valid Admin email is required").toLowerCase(),
  adminName: z.string().trim().min(2, "Admin name is required").max(120),
  adminPassword: z.string().min(8, "Password must be at least 8 characters").optional(),
  adminEmployeeCode: z.string().trim().min(2).max(32).optional(),
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  logoUrl: z.string().trim().url().optional().nullable().or(z.literal("")),
  email: z.string().trim().email().toLowerCase().optional().nullable().or(z.literal("")),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  industry: z.string().trim().max(120).optional().nullable(),
  status: z.nativeEnum(OrganizationStatus).optional(),
  assignAdmin: z
    .object({
      email: z.string().trim().email().toLowerCase(),
      fullName: z.string().trim().min(2).max(120).optional(),
      password: z.string().min(8).optional(),
      role: z.nativeEnum(OrganizationRole).default(OrganizationRole.ORG_ADMIN),
    })
    .optional(),
});

export const subscriptionPlanCreateSchema = z.object({
  code: z.string().trim().min(2).max(40).toUpperCase(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().nullable(),
  maxEmployees: z.coerce.number().int().min(1).max(100000),
  isCustomLimit: z.boolean().default(false),
  priceMonthly: z.coerce.number().int().min(0).default(0),
  currency: z.string().trim().min(3).max(8).default("USD"),
  sortOrder: z.coerce.number().int().min(0).max(100).default(0),
  isActive: z.boolean().default(true),
});

export const subscriptionPlanUpdateSchema = subscriptionPlanCreateSchema.partial();

export const assignOrganizationSubscriptionSchema = z.object({
  organizationId: z.string().min(1),
  planId: z.string().min(1),
  customEmployeeLimit: z.coerce.number().int().min(1).max(100000).optional().nullable(),
  status: z.nativeEnum(SubscriptionStatus).default(SubscriptionStatus.ACTIVE),
  startDate: z.string().regex(isoDateRegex),
  expiryDate: z.string().regex(isoDateRegex).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const platformSettingsUpdateSchema = z.object({
  platformName: z.string().trim().min(2).max(120).optional(),
  supportEmail: z.string().trim().email().toLowerCase().optional().nullable().or(z.literal("")),
  defaultTrialDays: z.coerce.number().int().min(1).max(365).optional(),
  defaultMaxEmployees: z.coerce.number().int().min(1).max(100000).optional(),
  expiryWarningDays: z.coerce.number().int().min(1).max(90).optional(),
  allowSelfRegistration: z.boolean().optional(),
});

const httpUrlSchema = z
  .string()
  .trim()
  .max(500, "Website link is too long")
  .refine((val) => {
    try {
      const parsed = new URL(val);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "Must be a valid http:// or https:// website link");

export const uiActionButtonCreateSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Button name is required")
    .max(40, "Button name must be at most 40 characters"),
  url: httpUrlSchema,
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});

export const uiActionButtonUpdateSchema = uiActionButtonCreateSchema.partial();

export const superAdminCreateSchema = z.object({
  email: z.string().trim().email("Valid email address is required").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  isActive: z.boolean().default(true),
});

export const platformUserUpdateSchema = z.object({
  email: z.string().trim().email("Valid email address is required").toLowerCase().optional(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128).optional().or(z.literal("")),
  platformRole: z.nativeEnum(PlatformRole).optional(),
  isActive: z.boolean().optional(),
});
