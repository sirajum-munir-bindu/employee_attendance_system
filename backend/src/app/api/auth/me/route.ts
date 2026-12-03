import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireAuth } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const [user, policy] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: ctx.userId },
        select: {
          id: true,
          email: true,
          role: true,
          isActive: true,
          lastLoginAt: true,
          employeeProfile: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              phone: true,
              avatarUrl: true,
              joinDate: true,
              employmentStatus: true,
              department: { select: { id: true, name: true, code: true } },
              designation: { select: { id: true, title: true } },
              defaultShift: true,
            },
          },
        },
      }),
      getActivePolicy(),
    ]);

    return ok({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        lastLoginAt: user.lastLoginAt,
        employee: user.employeeProfile,
      },
      policy: {
        timezone: policy.timezone,
        officeStartTime: policy.officeStartTime,
        officeEndTime: policy.officeEndTime,
        gracePeriodMinutes: policy.gracePeriodMinutes,
        lateThresholdMinutes: policy.lateThresholdMinutes,
        minimumWorkingMinutes: policy.minimumWorkingMinutes,
        workReportDeadlineTime: policy.workReportDeadlineTime,
        weekendDays: policy.weekendDays,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
