import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const cachedPrisma = globalForPrisma.prisma;
const hasLatestModels =
  cachedPrisma &&
  "meeting" in cachedPrisma &&
  "notice" in cachedPrisma &&
  "organization" in cachedPrisma &&
  "organizationMembership" in cachedPrisma &&
  "subscriptionPlan" in cachedPrisma &&
  "organizationSubscription" in cachedPrisma &&
  "platformSetting" in cachedPrisma &&
  "uiActionButton" in cachedPrisma;

export const prisma =
  (hasLatestModels ? cachedPrisma : undefined) ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
