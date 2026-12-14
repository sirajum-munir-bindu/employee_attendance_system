import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { badRequest, handleApiError, ok, parsePagination } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { pruneExpiredAuditLogs } from "@/lib/audit";
import { buildExcelResponse } from "@/lib/export-utils";
import { getActivePolicy } from "@/lib/policy";
import { addDaysIso, localDateTimeToUtc } from "@/lib/timezone";

export async function GET(req: Request) {
  try {
    const admin = await requireAdmin(req);
    await pruneExpiredAuditLogs(true);

    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format");
    const { page, limit, skip } = parsePagination(searchParams, 30, 100);
    const entityType = searchParams.get("entityType")?.trim();
    const email = searchParams.get("email")?.trim();
    const action = searchParams.get("action")?.trim();
    const day = (searchParams.get("day") || searchParams.get("date"))?.trim();

    const where: Prisma.AuditLogWhereInput = {
      organizationId: admin.organizationId,
    };
    if (entityType) {
      where.entityType = entityType;
    }

    if (action) {
      where.action = { contains: action, mode: "insensitive" };
    }

    if (email) {
      if (email.toLowerCase() === "system") {
        where.OR = [
          { actor: { email: { contains: email, mode: "insensitive" } } },
          { actorUserId: null },
        ];
      } else {
        where.actor = { email: { contains: email, mode: "insensitive" } };
      }
    }

    if (day) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        return badRequest("Invalid day format. Expected YYYY-MM-DD.");
      }
      const policy = await getActivePolicy(admin.organizationId);
      const startUtc = localDateTimeToUtc(day, "00:00", policy.timezone);
      const endUtc = localDateTimeToUtc(addDaysIso(day, 1), "00:00", policy.timezone);
      where.createdAt = { gte: startUtc, lt: endUtc };
    }

    if (format === "xlsx") {
      const rows = await prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 5000,
        include: {
          actor: { select: { email: true, role: true } },
        },
      });
      return buildExcelResponse(
        [
          {
            name: "Audit Logs",
            columns: [
              { header: "Timestamp (UTC)", key: "timestamp" },
              { header: "Actor Email", key: "actorEmail" },
              { header: "Actor Role", key: "actorRole" },
              { header: "Action", key: "action" },
              { header: "Entity Type", key: "entityType" },
              { header: "Entity ID", key: "entityId" },
              { header: "IP Address", key: "ipAddress" },
            ],
            rows: rows.map((r) => ({
              timestamp: r.createdAt.toISOString(),
              actorEmail: r.actor?.email ?? "System",
              actorRole: r.actor?.role ?? "",
              action: r.action,
              entityType: r.entityType,
              entityId: r.entityId ?? "",
              ipAddress: r.ipAddress ?? "",
            })),
          },
        ],
        "audit-logs.xlsx",
      );
    }
    const [total, items] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          actor: { select: { id: true, email: true, role: true } },
        },
      }),
    ]);

    return ok(items, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
