import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, created, handleApiError, ok } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { buildExcelResponse } from "@/lib/export-utils";
import { assertTenantEntitiesBelongToOrg } from "@/lib/tenant";
import { formatDateOnly, parseDateOnly } from "@/lib/timezone";
import { meetingCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const { searchParams } = new URL(req.url);
    const fromParam = searchParams.get("from")?.trim();
    const toParam = searchParams.get("to")?.trim();
    const search = searchParams.get("search")?.trim();
    const format = searchParams.get("format");

    const where: Prisma.MeetingWhereInput = {
      organizationId: admin.organizationId,
    };
    if (fromParam || toParam) {
      where.meetingDate = {
        ...(fromParam ? { gte: parseDateOnly(fromParam) } : {}),
        ...(toParam ? { lte: parseDateOnly(toParam) } : {}),
      };
    }

    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { notes: { contains: search, mode: "insensitive" } },
        {
          attendees: {
            some: {
              employee: {
                OR: [
                  { fullName: { contains: search, mode: "insensitive" } },
                  { employeeCode: { contains: search, mode: "insensitive" } },
                ],
              },
            },
          },
        },
      ];
    }

    const meetings = await prisma.meeting.findMany({
      where,
      orderBy: [{ meetingDate: "desc" }, { createdAt: "desc" }],
      take: 500,
      include: {
        attendees: {
          orderBy: { employee: { fullName: "asc" } },
          include: {
            employee: {
              select: {
                id: true,
                employeeCode: true,
                fullName: true,
                department: { select: { name: true } },
                designation: { select: { title: true } },
              },
            },
          },
        },
      },
    });

    const formatted = meetings.map((m) => ({
      ...m,
      meetingDate: formatDateOnly(m.meetingDate),
    }));

    if (format === "xlsx") {
      return buildExcelResponse(
        [
          {
            name: "Meeting Attendance",
            columns: [
              { header: "Meeting Date", key: "meetingDate" },
              { header: "Title", key: "title" },
              { header: "Total Attendees", key: "count" },
              { header: "Employees Attended", key: "employees", width: 45 },
              { header: "Notes", key: "notes" },
            ],
            rows: formatted.map((m) => ({
              meetingDate: m.meetingDate,
              title: m.title,
              count: m.attendees.length,
              employees: m.attendees
                .map((a) => `${a.employee.fullName} (${a.employee.employeeCode})`)
                .join(", "),
              notes: m.notes ?? "",
            })),
          },
        ],
        "meeting-attendance.xlsx",
      );
    }

    return ok(formatted);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const body = await req.json().catch(() => null);
    const parsed = meetingCreateSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Validation failed", parsed.error.flatten().fieldErrors);
    }

    const uniqueEmployeeIds = Array.from(new Set(parsed.data.employeeIds));
    await assertTenantEntitiesBelongToOrg(admin.organizationId, {
      employeeIds: uniqueEmployeeIds,
    });
    const title = parsed.data.title && parsed.data.title.length > 0 ? parsed.data.title : "Team Meeting";
    const meetingDate = parseDateOnly(parsed.data.meetingDate);

    const meeting = await prisma.meeting.create({
      data: {
        organizationId: admin.organizationId,
        title,
        meetingDate,
        notes: parsed.data.notes ?? null,
        createdById: admin.userId,
        attendees: {
          create: uniqueEmployeeIds.map((employeeId) => ({
            organizationId: admin.organizationId,
            employeeId,
          })),
        },
      },
      include: {
        attendees: {
          orderBy: { employee: { fullName: "asc" } },
          include: {
            employee: {
              select: {
                id: true,
                employeeCode: true,
                fullName: true,
                department: { select: { name: true } },
                designation: { select: { title: true } },
              },
            },
          },
        },
      },
    });

    await writeAuditLog({
      organizationId: admin.organizationId,
      actorUserId: admin.userId,
      action: "MEETING_ATTENDANCE_CREATED",
      entityType: "Meeting",
      entityId: meeting.id,
      afterData: {
        meetingDate: parsed.data.meetingDate,
        title,
        attendeeCount: uniqueEmployeeIds.length,
      },
      req,
    });

    return created({
      ...meeting,
      meetingDate: formatDateOnly(meeting.meetingDate),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
