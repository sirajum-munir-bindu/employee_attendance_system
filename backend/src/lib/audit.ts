import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getClientIp } from "./rate-limit";

export const AUDIT_LOG_RETENTION_DAYS = 7;
const PRUNE_THROTTLE_MS = 10 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

const globalForAudit = globalThis as unknown as {
  lastAuditPruneAt?: number;
  auditPruneInFlight?: Promise<number> | null;
  auditPruneTimerStarted?: boolean;
};

/**
 * Deletes audit log rows older than AUDIT_LOG_RETENTION_DAYS (1 week).
 */
export async function pruneExpiredAuditLogs(force = false): Promise<number> {
  const now = Date.now();
  if (!force && globalForAudit.lastAuditPruneAt && now - globalForAudit.lastAuditPruneAt < PRUNE_THROTTLE_MS) {
    return 0;
  }
  if (globalForAudit.auditPruneInFlight) {
    return globalForAudit.auditPruneInFlight;
  }

  const cutoff = new Date(now - AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  globalForAudit.auditPruneInFlight = prisma.auditLog
    .deleteMany({ where: { createdAt: { lt: cutoff } } })
    .then((res) => {
      globalForAudit.lastAuditPruneAt = Date.now();
      return res.count;
    })
    .catch((err) => {
      console.error("Failed to prune expired audit logs:", err);
      return 0;
    })
    .finally(() => {
      globalForAudit.auditPruneInFlight = null;
    });

  return globalForAudit.auditPruneInFlight;
}

function ensureAuditPruneSchedule() {
  if (globalForAudit.auditPruneTimerStarted || process.env.NEXT_PHASE === "phase-production-build") {
    return;
  }
  globalForAudit.auditPruneTimerStarted = true;
  const timer = setInterval(() => {
    void pruneExpiredAuditLogs(true);
  }, PRUNE_INTERVAL_MS);
  if (typeof timer.unref === "function") {
    timer.unref();
  }
}

interface AuditInput {
  organizationId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  req?: Request;
}

export async function writeAuditLog(input: AuditInput) {
  ensureAuditPruneSchedule();
  try {
    await prisma.auditLog.create({
      data: {
        organizationId: input.organizationId ?? null,
        actorUserId: input.actorUserId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        beforeData:
          input.beforeData !== undefined
            ? (JSON.parse(JSON.stringify(input.beforeData)) as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        afterData:
          input.afterData !== undefined
            ? (JSON.parse(JSON.stringify(input.afterData)) as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        ipAddress: input.req ? getClientIp(input.req) : null,
        userAgent: input.req ? input.req.headers.get("user-agent") : null,
      },
    });
    void pruneExpiredAuditLogs();
  } catch (err) {
    console.error("Failed to write audit log:", err);
  }
}

export async function createNotification(input: {
  organizationId?: string | null;
  userId: string;
  title: string;
  body: string;
  type?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.notification.create({
      data: {
        organizationId: input.organizationId ?? null,
        userId: input.userId,
        title: input.title,
        body: input.body,
        type: input.type ?? "GENERAL",
        metadata: input.metadata
          ? (JSON.parse(JSON.stringify(input.metadata)) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });
  } catch (err) {
    console.error("Failed to create notification:", err);
  }
}
