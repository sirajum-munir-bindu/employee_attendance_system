import assert from "node:assert/strict";
import { OrganizationRole, PlatformRole, UserRole } from "@prisma/client";
import {
  isAdminRole,
  signAccessToken,
  signOrgSelectionToken,
  toLegacyUserRole,
  toOrganizationRole,
  verifyAccessToken,
  verifyOrgSelectionToken,
} from "../src/lib/auth";
import { prisma } from "../src/lib/prisma";
import {
  assertCanAddEmployee,
  assertTenantEntitiesBelongToOrg,
  ensureDefaultSubscriptionPlans,
  generateNextOrganizationCode,
  provisionDefaultOrgEntities,
  slugifyOrganizationName,
} from "../src/lib/tenant";

async function runUnitAuthChecks() {
  console.log("1) Running JWT & Role Mapping unit security checks...");

  assert.equal(toLegacyUserRole(OrganizationRole.ORG_ADMIN), UserRole.ADMIN);
  assert.equal(toLegacyUserRole(OrganizationRole.HR_MANAGER), UserRole.HR_MANAGER);
  assert.equal(toLegacyUserRole(OrganizationRole.EMPLOYEE), UserRole.EMPLOYEE);

  assert.equal(toOrganizationRole("ADMIN"), OrganizationRole.ORG_ADMIN);
  assert.equal(toOrganizationRole("ORG_ADMIN"), OrganizationRole.ORG_ADMIN);
  assert.equal(toOrganizationRole("EMPLOYEE"), OrganizationRole.EMPLOYEE);

  assert.equal(isAdminRole(OrganizationRole.ORG_ADMIN), true);
  assert.equal(isAdminRole(OrganizationRole.HR_MANAGER), true);
  assert.equal(isAdminRole(OrganizationRole.EMPLOYEE), false);

  const token = await signAccessToken({
    sub: "user_123",
    email: "alice@org-a.com",
    platformRole: PlatformRole.USER,
    organizationId: "org_a",
    membershipId: "mem_a",
    orgRole: OrganizationRole.ORG_ADMIN,
    role: UserRole.ADMIN,
    employeeId: "emp_a",
  });
  const claims = await verifyAccessToken(token);
  assert.equal(claims.sub, "user_123");
  assert.equal(claims.organizationId, "org_a");
  assert.equal(claims.membershipId, "mem_a");
  assert.equal(claims.orgRole, OrganizationRole.ORG_ADMIN);

  const selToken = await signOrgSelectionToken("user_123", "alice@org-a.com");
  const selClaims = await verifyOrgSelectionToken(selToken);
  assert.equal(selClaims.sub, "user_123");

  // Selection tokens must never be accepted as API access tokens
  await assert.rejects(async () => {
    const asAccess = await verifyAccessToken(selToken);
    if (!asAccess.organizationId) {
      throw new Error("Missing organizationId");
    }
  });

  console.log("   ✓ Auth token & role isolation checks passed.");
}

async function runDatabaseIsolationChecks() {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl || dbUrl.includes("NEON_USER")) {
    console.log("2) Skipping live DB tenant isolation checks (no real DATABASE_URL configured).");
    return;
  }

  console.log("2) Running live database multi-tenant isolation checks...");

  const tag = `iso_${Date.now()}`;
  const plan = await prisma.subscriptionPlan.upsert({
    where: { code: "STARTER" },
    update: {},
    create: { code: "STARTER", name: "Starter", maxEmployees: 20, sortOrder: 1 },
  });

  const orgA = await prisma.organization.create({
    data: {
      code: `ORG-TA-${tag.slice(-4)}`,
      name: `Test Org A ${tag}`,
      slug: `test-org-a-${tag}`,
    },
  });
  const orgB = await prisma.organization.create({
    data: {
      code: `ORG-TB-${tag.slice(-4)}`,
      name: `Test Org B ${tag}`,
      slug: `test-org-b-${tag}`,
    },
  });

  try {
    // Give Org A a strict 1-employee cap to test quota enforcement
    await prisma.organizationSubscription.create({
      data: {
        organizationId: orgA.id,
        planId: plan.id,
        customEmployeeLimit: 1,
        status: "ACTIVE",
        startDate: new Date(),
        isCurrent: true,
      },
    });

    const [deptA, desigA, deptB, desigB] = await Promise.all([
      prisma.department.create({ data: { organizationId: orgA.id, name: "Engineering", code: "ENG" } }),
      prisma.designation.create({ data: { organizationId: orgA.id, title: "Engineer", level: 1 } }),
      prisma.department.create({ data: { organizationId: orgB.id, name: "Engineering", code: "ENG" } }),
      prisma.designation.create({ data: { organizationId: orgB.id, title: "Engineer", level: 1 } }),
    ]);

    // Same department/designation names allowed in two different organizations
    assert.notEqual(deptA.id, deptB.id);
    assert.notEqual(desigA.id, desigB.id);

    // Cross-tenant foreign-key reference must be rejected
    await assert.rejects(
      () =>
        assertTenantEntitiesBelongToOrg(orgA.id, {
          departmentId: deptB.id,
        }),
      /Department not found in your organization/,
    );

    const userA = await prisma.user.create({
      data: {
        email: `${tag}_a@example.com`,
        passwordHash: "hash",
      },
    });

    await prisma.employeeProfile.create({
      data: {
        organizationId: orgA.id,
        userId: userA.id,
        employeeCode: "EMP-001",
        fullName: "Org A Employee",
        departmentId: deptA.id,
        designationId: desigA.id,
        joinDate: new Date(),
      },
    });

    // Adding a 2nd employee to Org A must fail because customEmployeeLimit = 1
    await assert.rejects(() => assertCanAddEmployee(orgA.id), /Employee limit reached/);

    // Same user & same employeeCode can belong to Org B cleanly without collision
    const memB = await prisma.organizationMembership.create({
      data: { organizationId: orgB.id, userId: userA.id, role: "EMPLOYEE" },
    });
    const empB = await prisma.employeeProfile.create({
      data: {
        organizationId: orgB.id,
        membershipId: memB.id,
        userId: userA.id,
        employeeCode: "EMP-001",
        fullName: "Org B Profile Same User",
        departmentId: deptB.id,
        designationId: desigB.id,
        joinDate: new Date(),
      },
    });
    assert.equal(empB.organizationId, orgB.id);

    // Verify organization provisioning transaction path
    await ensureDefaultSubscriptionPlans();
    const provisioned = await prisma.$transaction(
      async (tx) => {
        const nextCode = await generateNextOrganizationCode(tx);
        const orgC = await tx.organization.create({
          data: {
            code: nextCode,
            name: `Provisioned ${tag}`,
            slug: slugifyOrganizationName(`Provisioned ${tag}`, nextCode),
          },
        });
        const seeded = await provisionDefaultOrgEntities(tx, orgC.id, orgC.name);
        return { orgC, seeded };
      },
      { maxWait: 10000, timeout: 20000 },
    );
    assert.ok(provisioned.seeded.hrDepartment.id);
    await prisma.organization.delete({ where: { id: provisioned.orgC.id } });

    console.log("   ✓ Live database tenant isolation, org provisioning, and quota checks passed.");
  } finally {
    await prisma.organization.deleteMany({ where: { id: { in: [orgA.id, orgB.id] } } });
    await prisma.user.deleteMany({ where: { email: `${tag}_a@example.com` } });
  }
}

async function main() {
  await runUnitAuthChecks();
  await runDatabaseIsolationChecks();
}

main()
  .catch((err: { code?: string }) => {
    if (err?.code === "P2021") {
      console.error(
        "\nDatabase tables are not migrated yet. Back up your DB and run:\n  npm run db:migrate:multitenant\n  npx prisma db push\nbefore running live database isolation tests.\n",
      );
    } else {
      console.error("Tenant isolation test failed:", err);
    }
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
