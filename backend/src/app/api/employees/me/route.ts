import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";

export async function GET(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const [profile, policy, approvedLeaves] = await Promise.all([
      prisma.employeeProfile.findFirstOrThrow({
        where: { id: ctx.employeeId, organizationId: ctx.organizationId },
        include: {
          user: { select: { id: true, email: true, lastLoginAt: true } },
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
          defaultShift: true,
        },
      }),
      getActivePolicy(ctx.organizationId),
      prisma.leaveRequest.findMany({
        where: {
          organizationId: ctx.organizationId,
          employeeId: ctx.employeeId,
          status: "APPROVED",
          startDate: { gte: new Date(`${new Date().getUTCFullYear()}-01-01T00:00:00.000Z`) },
        },
      }),
    ]);

    const used = { ANNUAL: 0, CASUAL: 0, SICK: 0, UNPAID: 0 };
    for (const lr of approvedLeaves) {
      const days = Math.max(
        1,
        Math.round((lr.endDate.getTime() - lr.startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1,
      );
      used[lr.leaveType] += days;
    }

    return ok({
      ...profile,
      user: {
        ...profile.user,
        role: ctx.role,
        orgRole: ctx.orgRole,
      },
      organization: ctx.organization,
      leaveSummary: {
        annual: { quota: policy.annualLeaveQuota, used: used.ANNUAL },
        casual: { quota: policy.casualLeaveQuota, used: used.CASUAL },
        sick: { quota: policy.sickLeaveQuota, used: used.SICK },
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
