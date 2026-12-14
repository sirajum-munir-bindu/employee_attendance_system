import { prisma } from "@/lib/prisma";
import { badRequest, conflict, created, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { holidayCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const holidays = await prisma.holiday.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { holidayDate: "asc" },
    });
    return ok(holidays.map((h) => ({ ...h, holidayDate: formatDateOnly(h.holidayDate) })));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = holidayCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const holidayDate = parseDateOnly(parsed.data.holidayDate);
    const existing = await prisma.holiday.findUnique({
      where: {
        organizationId_holidayDate: {
          organizationId: admin.organizationId,
          holidayDate,
        },
      },
    });
    if (existing) {
      return conflict("A holiday already exists on this date");
    }

    const holiday = await prisma.holiday.create({
      data: {
        organizationId: admin.organizationId,
        title: parsed.data.title,
        holidayDate,
        description: parsed.data.description ?? null,
        isRecurring: parsed.data.isRecurring ?? false,
      },
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "HOLIDAY_CREATED",
      entityType: "Holiday",
      entityId: holiday.id,
      afterData: { title: holiday.title, date: parsed.data.holidayDate },
      req,
    });

    return created({ ...holiday, holidayDate: formatDateOnly(holiday.holidayDate) });
  } catch (err) {
    return handleApiError(err);
  }
}
