# Multi-Tenant SaaS Deployment, Migration & Rollback Guide

This guide covers safe zero-data-loss migration of your existing single-tenant OfficeSync production database (Neon PostgreSQL), Vercel deployment, and rebuilding your single shared Android APK.

---

## 1. Environment Variables

### Backend / Vercel (`backend/.env`)

Verify these environment variables in Vercel Project Settings (Production & Preview) and locally when running migrations:

```env
DATABASE_URL="postgresql://...pooler.neon.tech/neondb?sslmode=require"
DIRECT_URL="postgresql://...neon.tech/neondb?sslmode=require"
JWT_ACCESS_SECRET="<strong-random-64-char-hex>"
JWT_REFRESH_SECRET="<strong-different-64-char-hex>"
ACCESS_TOKEN_TTL_SECONDS=900
REFRESH_TOKEN_TTL_DAYS=30
CRON_SECRET="<vercel-cron-bearer-secret>"

# One-time migration configuration (used by migrate-multitenant.ts)
DEFAULT_ORG_NAME="OfficeSync Default Organization"
SUPER_ADMIN_EMAIL="your-super-admin@example.com"
```

### Mobile (`mobile/.env` / EAS Secrets)

The mobile app does **NOT** hold database credentials or JWT secrets—only the public backend URL:

```env
EXPO_PUBLIC_API_URL="https://officesync.bindudev.xyz"
```

---

## 2. Database Backup (Required Before Migrating Production)

Before touching production:

1. In the **Neon Console**, create an instant **Branch / Snapshot** (e.g., `pre-multitenant-backup`) of your `main` branch.
2. Optionally create a local logical backup using `DIRECT_URL`:

```bash
pg_dump "$DIRECT_URL" --no-owner --no-acl -F c -f officesync_pre_multitenant_$(date +%Y%m%d).dump
```

---

## 3. Zero-Data-Loss Database Migration Steps

> **Important:** Run Steps A–C against your Neon database **before** deploying the new code to Vercel (because `backend/scripts/build.mjs` runs `prisma db push --skip-generate`, which requires existing rows to already have `organizationId` populated).

```bash
cd backend

# Step A: Generate the updated Prisma Client locally
npm install
npx prisma generate

# Step B: Run the idempotent Expand -> Backfill -> Verify -> Contract migration script
# Replace SUPER_ADMIN_EMAIL with the existing or target platform-owner account email
SUPER_ADMIN_EMAIL="admin@company.local" \
DEFAULT_ORG_NAME="My Company Name" \
npm run db:migrate:multitenant

# Step C: Push final composite unique indexes & foreign keys
npx prisma db push
```

What `npm run db:migrate:multitenant` does safely:
1. Creates SaaS enums and tables (`Organization`, `OrganizationMembership`, `SubscriptionPlan`, `OrganizationSubscription`, `PlatformSetting`).
2. Seeds the default plans (`Starter`, `Business`, `Professional`, `Enterprise`).
3. Creates `ORG-0001` and promotes `SUPER_ADMIN_EMAIL` (or the oldest active `ADMIN`) to `SUPER_ADMIN` while keeping their `ORG_ADMIN` membership in `ORG-0001`.
4. Backfills `organizationId` and `OrganizationMembership` links across all existing employees, attendance records, rosters, work reports, meetings, holidays, policies, notices, and notifications with **zero row deletion**.
5. Verifies zero `NULL` `organizationId` values remain before applying `NOT NULL`.

---

## 4. Automated Isolation & Type Verification

Run locally from `backend/`:

```bash
cd backend
npx tsc --noEmit
npm run lint
npm run test:isolation
```

Run locally from `mobile/`:

```bash
cd mobile
npx tsc --noEmit
npm run lint
```

---

## 5. GitHub & Vercel Deployment

Once the migration and local verification checks succeed:

```bash
git status
git add .
git commit -m "feat: transform OfficeSync into multi-tenant SaaS platform"
git push origin main
```

Vercel will automatically build `backend` via `node scripts/build.mjs` (`prisma generate` → `prisma db push --skip-generate` → `next build`).

Post-deploy smoke checks:
1. Open `/login` and sign in with your Super Admin credentials → confirm access to `/super-admin`.
2. Create a test organization (`ORG-0002`) under `/super-admin/organizations/create` with a Starter (or custom) limit.
3. Verify Org Admin login for both `ORG-0001` and `ORG-0002` — confirm complete isolation of employees, attendance logs, rosters, meetings, notices, and work reports.

---

## 6. Rebuild ONE Shared Android APK (Expo EAS)

All organizations share the **same APK** (`com.officesync.attendance`):

```bash
cd mobile
eas build --platform android --profile preview
```

Once complete, download and distribute the single `.apk` from the EAS build link to every organization. Users belonging to one organization log straight in; users belonging to multiple organizations get the interactive **Organization Selection** screen automatically.

---

## 7. Rollback Procedure

If anything goes wrong during migration:

1. **Database Rollback (Instant via Neon)**:
   - Restore your Neon `main` branch from the `pre-multitenant-backup` snapshot/branch created in Step 2 (or `pg_restore` to a clean branch and swap `DATABASE_URL` / `DIRECT_URL`).
2. **Application Rollback (Vercel & Git)**:
   - In **Vercel Dashboard → Deployments**, select the previous working deployment and click **Promote to Production**, or revert the git commit (`git revert <commit>` and push).
