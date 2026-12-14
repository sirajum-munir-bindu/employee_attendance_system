import { prisma } from "@/lib/prisma";
import { handleApiError, ok } from "@/lib/api-response";
import { requireEmployeeAuth } from "@/lib/auth";
import { getActivePolicy } from "@/lib/policy";
import { formatDateOnly, getLocalDateString, parseDateOnly } from "@/lib/timezone";

export async function GET(req: Request) {
  try {
    const ctx = await requireEmployeeAuth(req);
    const policy = await getActivePolicy(ctx.organizationId);
    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date");
    const targetIso = dateParam || getLocalDateString(new Date(), policy.timezone);

    const activities = await prisma.workActivity.findMany({
      where: {
        organizationId: ctx.organizationId,
        employeeId: ctx.employeeId,
        ...(searchParams.get("all") === "true" ? {} : { activityDate: parseDateOnly(targetIso) }),
      },
      orderBy: [{ activityDate: "desc" }, { createdAt: "desc" }],
    });

    return ok({
      date: targetIso,
      items: activities.map((a) => ({
        ...a,
        activityDate: formatDateOnly(a.activityDate),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
