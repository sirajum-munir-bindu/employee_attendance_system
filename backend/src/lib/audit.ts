import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getClientIp } from "./rate-limit";

interface AuditInput {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  req?: Request;
}

export async function writeAuditLog(input: AuditInput) {
  try {
    await prisma.auditLog.create({
      data: {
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
  } catch (err) {
    console.error("Failed to write audit log:", err);
  }
}

export async function createNotification(input: {
  userId: string;
  title: string;
  body: string;
  type?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.notification.create({
      data: {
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
