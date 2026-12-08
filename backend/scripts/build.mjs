import { execSync } from "node:child_process";

function run(cmd, extraEnv = {}) {
  execSync(cmd, {
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
}

// 1. Always generate Prisma Client matching prisma/schema.prisma
run("npx prisma generate");

// 2. On Vercel (or whenever a real DATABASE_URL is configured), sync the DB schema automatically
const dbUrl = process.env.DATABASE_URL?.trim();
const isPlaceholderDb = !dbUrl || dbUrl.includes("NEON_USER") || dbUrl.includes("your-project");

if (dbUrl && !isPlaceholderDb) {
  const explicitDirectUrl = process.env.DIRECT_URL?.trim();
  const derivedDirectUrl = explicitDirectUrl || dbUrl.replace("-pooler.", ".");
  console.log("Syncing PostgreSQL schema with prisma db push...");

  try {
    run("npx prisma db push --skip-generate", {
      DIRECT_URL: derivedDirectUrl,
    });
  } catch (err) {
    if (!explicitDirectUrl && derivedDirectUrl !== dbUrl) {
      console.warn("Direct URL push failed, retrying with DATABASE_URL...");
      try {
        run("npx prisma db push --skip-generate", {
          DIRECT_URL: dbUrl,
        });
      } catch (retryErr) {
        if (process.env.VERCEL === "1") {
          throw retryErr;
        }
        console.warn("Warning: Local prisma db push skipped:", retryErr);
      }
    } else if (process.env.VERCEL === "1") {
      throw err;
    } else {
      console.warn("Warning: Local prisma db push skipped:", err);
    }
  }
} else {
  console.log("Skipping prisma db push (no active DATABASE_URL configured).");
}

// 3. Build Next.js application
run("npx next build");
