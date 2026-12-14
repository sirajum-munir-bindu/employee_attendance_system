import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function cuidLike(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
}

async function main() {
  console.log("Starting idempotent Multi-Tenant SaaS migration (Expand -> Backfill -> Verify -> Contract)...");

  // 1. Create SaaS enums idempotently
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PlatformRole') THEN
        CREATE TYPE "PlatformRole" AS ENUM ('SUPER_ADMIN', 'USER');
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrganizationRole') THEN
        CREATE TYPE "OrganizationRole" AS ENUM ('ORG_ADMIN', 'HR_MANAGER', 'EMPLOYEE');
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrganizationStatus') THEN
        CREATE TYPE "OrganizationStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'EXPIRED', 'INACTIVE');
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SubscriptionStatus') THEN
        CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'TRIAL', 'EXPIRED', 'SUSPENDED', 'CANCELLED');
      END IF;
    END $$;
  `);

  // 2. Expand User table with platformRole
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User"
    ADD COLUMN IF NOT EXISTS "platformRole" "PlatformRole" NOT NULL DEFAULT 'USER';
  `);

  // 3. Create SaaS tables if they do not yet exist
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "Organization" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "code" TEXT NOT NULL UNIQUE,
      "name" TEXT NOT NULL,
      "slug" TEXT NOT NULL UNIQUE,
      "logoUrl" TEXT,
      "email" TEXT,
      "phone" TEXT,
      "address" TEXT,
      "industry" TEXT,
      "status" "OrganizationStatus" NOT NULL DEFAULT 'ACTIVE',
      "createdById" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "OrganizationMembership" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "organizationId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "role" "OrganizationRole" NOT NULL DEFAULT 'EMPLOYEE',
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "isDefault" BOOLEAN NOT NULL DEFAULT false,
      "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "OrganizationMembership_userId_organizationId_key" UNIQUE ("userId", "organizationId")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "SubscriptionPlan" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "code" TEXT NOT NULL UNIQUE,
      "name" TEXT NOT NULL,
      "description" TEXT,
      "maxEmployees" INTEGER NOT NULL DEFAULT 20,
      "isCustomLimit" BOOLEAN NOT NULL DEFAULT false,
      "priceMonthly" INTEGER NOT NULL DEFAULT 0,
      "currency" TEXT NOT NULL DEFAULT 'USD',
      "features" JSONB,
      "sortOrder" INTEGER NOT NULL DEFAULT 0,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "OrganizationSubscription" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "organizationId" TEXT NOT NULL,
      "planId" TEXT NOT NULL,
      "customEmployeeLimit" INTEGER,
      "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
      "startDate" DATE NOT NULL,
      "expiryDate" DATE,
      "isCurrent" BOOLEAN NOT NULL DEFAULT true,
      "notes" TEXT,
      "assignedById" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PlatformSetting" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "platformName" TEXT NOT NULL DEFAULT 'OfficeSync SaaS',
      "supportEmail" TEXT,
      "defaultTrialDays" INTEGER NOT NULL DEFAULT 14,
      "defaultMaxEmployees" INTEGER NOT NULL DEFAULT 20,
      "expiryWarningDays" INTEGER NOT NULL DEFAULT 7,
      "allowSelfRegistration" BOOLEAN NOT NULL DEFAULT false,
      "updatedById" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 4. Expand all tenant-owned tables with nullable organizationId (and membershipId)
  const tenantTables = [
    "Department",
    "Designation",
    "Shift",
    "EmployeeProfile",
    "EmployeeRoster",
    "Attendance",
    "AttendanceCorrectionRequest",
    "WorkReport",
    "WorkActivity",
    "LeaveRequest",
    "Holiday",
    "AttendancePolicy",
    "Notification",
    "AuditLog",
    "Meeting",
    "MeetingAttendee",
    "Notice",
    "RefreshToken",
  ];

  const existingTenantTables: string[] = [];
  for (const table of tenantTables) {
    const regRows = await prisma.$queryRawUnsafe<Array<{ oid: string | null }>>(
      `SELECT to_regclass($1)::text AS oid;`,
      `public."${table}"`,
    );
    if (!regRows[0]?.oid) {
      console.log(`Skipping "${table}" (table does not exist yet; prisma db push will create it).`);
      continue;
    }
    existingTenantTables.push(table);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "${table}"
      ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
    `);
  }

  if (existingTenantTables.includes("EmployeeProfile")) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "EmployeeProfile"
      ADD COLUMN IF NOT EXISTS "membershipId" TEXT;
    `);
  }

  if (existingTenantTables.includes("RefreshToken")) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "RefreshToken"
      ADD COLUMN IF NOT EXISTS "membershipId" TEXT;
    `);
  }

  // 5. Seed PlatformSetting + default SubscriptionPlans
  await prisma.$executeRawUnsafe(`
    INSERT INTO "PlatformSetting" ("id", "platformName", "defaultTrialDays", "defaultMaxEmployees", "expiryWarningDays", "allowSelfRegistration")
    VALUES ('platform', 'OfficeSync SaaS', 14, 20, 7, false)
    ON CONFLICT ("id") DO NOTHING;
  `);

  const defaultPlans = [
    {
      id: "plan_starter",
      code: "STARTER",
      name: "Starter",
      description: "Up to 20 employees for small teams",
      maxEmployees: 20,
      isCustomLimit: false,
      sortOrder: 1,
    },
    {
      id: "plan_business",
      code: "BUSINESS",
      name: "Business",
      description: "Up to 50 employees for growing organizations",
      maxEmployees: 50,
      isCustomLimit: false,
      sortOrder: 2,
    },
    {
      id: "plan_professional",
      code: "PROFESSIONAL",
      name: "Professional",
      description: "Up to 100 employees with multi-department analytics",
      maxEmployees: 100,
      isCustomLimit: false,
      sortOrder: 3,
    },
    {
      id: "plan_enterprise",
      code: "ENTERPRISE",
      name: "Enterprise",
      description: "Custom employee limits for large enterprises",
      maxEmployees: 5000,
      isCustomLimit: true,
      sortOrder: 4,
    },
  ];

  for (const plan of defaultPlans) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "description", "maxEmployees", "isCustomLimit", "sortOrder")
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT ("code") DO NOTHING;`,
      plan.id,
      plan.code,
      plan.name,
      plan.description,
      plan.maxEmployees,
      plan.isCustomLimit,
      plan.sortOrder,
    );
  }

  // 6. Create or find Default Organization (ORG-0001)
  const defaultOrgName = process.env.DEFAULT_ORG_NAME?.trim() || "OfficeSync Default Organization";
  const existingOrgs = await prisma.$queryRawUnsafe<Array<{ id: string; code: string }>>(
    `SELECT "id", "code" FROM "Organization" ORDER BY "createdAt" ASC LIMIT 1;`,
  );

  let defaultOrgId: string;
  if (existingOrgs.length > 0) {
    defaultOrgId = existingOrgs[0].id;
    console.log(`Using existing primary organization: ${existingOrgs[0].code} (${defaultOrgId})`);
  } else {
    defaultOrgId = cuidLike("org");
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Organization" ("id", "code", "name", "slug", "status", "industry")
       VALUES ($1, 'ORG-0001', $2, 'default-organization', 'ACTIVE', 'Technology');`,
      defaultOrgId,
      defaultOrgName,
    );
    console.log(`Created default organization ORG-0001 (${defaultOrgId}): ${defaultOrgName}`);
  }

  // Ensure default organization has a current subscription covering all existing employees
  const empCountRows = await prisma.$queryRawUnsafe<Array<{ cnt: bigint }>>(
    `SELECT COUNT(*)::bigint AS cnt FROM "EmployeeProfile" WHERE "deletedAt" IS NULL;`,
  );
  const existingEmpCount = Number(empCountRows[0]?.cnt ?? 0);
  const existingSubs = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT "id" FROM "OrganizationSubscription" WHERE "organizationId" = $1 AND "isCurrent" = true LIMIT 1;`,
    defaultOrgId,
  );
  if (existingSubs.length === 0) {
    const planRows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT "id" FROM "SubscriptionPlan" WHERE "code" = 'ENTERPRISE' LIMIT 1;`,
    );
    const planId = planRows[0]?.id ?? "plan_enterprise";
    const subId = cuidLike("sub");
    const limitOverride = existingEmpCount > 5000 ? existingEmpCount + 100 : null;
    await prisma.$executeRawUnsafe(
      `INSERT INTO "OrganizationSubscription" ("id", "organizationId", "planId", "customEmployeeLimit", "status", "startDate", "expiryDate", "isCurrent", "notes")
       VALUES ($1, $2, $3, $4, 'ACTIVE', CURRENT_DATE, (CURRENT_DATE + INTERVAL '365 days')::date, true, 'Migrated default organization subscription');`,
      subId,
      defaultOrgId,
      planId,
      limitOverride,
    );
  }

  // 7. Promote initial Super Admin if none exists yet
  const superAdminCountRows = await prisma.$queryRawUnsafe<Array<{ cnt: bigint }>>(
    `SELECT COUNT(*)::bigint AS cnt FROM "User" WHERE "platformRole" = 'SUPER_ADMIN';`,
  );
  if (Number(superAdminCountRows[0]?.cnt ?? 0) === 0) {
    const targetEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    if (targetEmail) {
      const updated = await prisma.$executeRawUnsafe(
        `UPDATE "User" SET "platformRole" = 'SUPER_ADMIN' WHERE LOWER("email") = $1;`,
        targetEmail,
      );
      console.log(`Promoted SUPER_ADMIN by SUPER_ADMIN_EMAIL (${targetEmail}): ${updated} user(s)`);
    } else {
      const firstAdmins = await prisma.$queryRawUnsafe<Array<{ id: string; email: string }>>(
        `SELECT "id", "email" FROM "User" WHERE "role" = 'ADMIN' AND "isActive" = true ORDER BY "createdAt" ASC LIMIT 1;`,
      );
      if (firstAdmins.length > 0) {
        await prisma.$executeRawUnsafe(
          `UPDATE "User" SET "platformRole" = 'SUPER_ADMIN' WHERE "id" = $1;`,
          firstAdmins[0].id,
        );
        console.log(`Promoted existing admin ${firstAdmins[0].email} to SUPER_ADMIN.`);
      }
    }
  }

  // 8. Backfill OrganizationMemberships for all existing users
  const usersWithoutMembership = await prisma.$queryRawUnsafe<
    Array<{ id: string; role: string; isActive: boolean }>
  >(
    `SELECT u."id", u."role"::text AS role, u."isActive"
     FROM "User" u
     LEFT JOIN "OrganizationMembership" m ON m."userId" = u."id" AND m."organizationId" = $1
     WHERE m."id" IS NULL;`,
    defaultOrgId,
  );

  for (const u of usersWithoutMembership) {
    const orgRole =
      u.role === "ADMIN" ? "ORG_ADMIN" : u.role === "HR_MANAGER" ? "HR_MANAGER" : "EMPLOYEE";
    await prisma.$executeRawUnsafe(
      `INSERT INTO "OrganizationMembership" ("id", "organizationId", "userId", "role", "isActive", "isDefault")
       VALUES ($1, $2, $3, $4::"OrganizationRole", $5, true)
       ON CONFLICT ("userId", "organizationId") DO NOTHING;`,
      cuidLike("mem"),
      defaultOrgId,
      u.id,
      orgRole,
      u.isActive,
    );
  }

  // 9. Backfill organizationId on all existing rows
  for (const table of existingTenantTables) {
    const updated = await prisma.$executeRawUnsafe(
      `UPDATE "${table}" SET "organizationId" = $1 WHERE "organizationId" IS NULL;`,
      defaultOrgId,
    );
    if (updated > 0) {
      console.log(`Backfilled ${updated} row(s) in "${table}" with organizationId=${defaultOrgId}`);
    }
  }

  // Link EmployeeProfile.membershipId & RefreshToken.membershipId
  if (existingTenantTables.includes("EmployeeProfile")) {
    await prisma.$executeRawUnsafe(
      `UPDATE "EmployeeProfile" ep
       SET "membershipId" = m."id"
       FROM "OrganizationMembership" m
       WHERE ep."userId" = m."userId"
         AND ep."organizationId" = m."organizationId"
         AND ep."membershipId" IS NULL;`,
    );
  }

  if (existingTenantTables.includes("RefreshToken")) {
    await prisma.$executeRawUnsafe(
      `UPDATE "RefreshToken" rt
       SET "membershipId" = m."id"
       FROM "OrganizationMembership" m
       WHERE rt."userId" = m."userId"
         AND rt."organizationId" = m."organizationId"
         AND rt."membershipId" IS NULL;`,
    );
  }

  // 10. Strict post-backfill verification before enforcing NOT NULL
  const strictTenantTables = existingTenantTables.filter(
    (t) => t !== "Notification" && t !== "AuditLog" && t !== "RefreshToken",
  );
  for (const table of strictTenantTables) {
    const nullRows = await prisma.$queryRawUnsafe<Array<{ cnt: bigint }>>(
      `SELECT COUNT(*)::bigint AS cnt FROM "${table}" WHERE "organizationId" IS NULL;`,
    );
    const cnt = Number(nullRows[0]?.cnt ?? 0);
    if (cnt > 0) {
      throw new Error(`Verification failed: ${cnt} row(s) in "${table}" still have NULL organizationId.`);
    }
  }

  // 11. Contract: set NOT NULL on strict tenant tables so prisma db push succeeds cleanly
  for (const table of strictTenantTables) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "${table}"
      ALTER COLUMN "organizationId" SET NOT NULL;
    `);
  }

  console.log("Multi-tenant backfill & verification succeeded with zero data loss.");
  console.log("Next step: run `npx prisma db push` to finalize composite indexes and foreign keys.");
}

main()
  .catch((err) => {
    console.error("Multi-tenant migration failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
