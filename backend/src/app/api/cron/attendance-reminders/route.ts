import { handleApiError, ok, unauthorized } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { ReminderKind, sendDailyAttendanceReminders } from "@/lib/push";

async function authorizeCronOrAdmin(req: Request): Promise<string | undefined> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization");

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return undefined;
  }
  if (!cronSecret && req.headers.get("x-vercel-cron") === "1") {
    return undefined;
  }

  try {
    const admin = await requireAdmin(req);
    return admin.organizationId;
  } catch {
    throw unauthorized("Unauthorized cron or admin request");
  }
}

function parseKind(raw: string | null): ReminderKind {
  if (raw === "checkin" || raw === "work_report") return raw;
  return "auto";
}

export async function GET(req: Request) {
  try {
    const organizationId = await authorizeCronOrAdmin(req);
    const { searchParams } = new URL(req.url);
    const kind = parseKind(searchParams.get("type"));
    const force = searchParams.get("force") === "true";

    const result = await sendDailyAttendanceReminders({ organizationId, kind, force });
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const organizationId = await authorizeCronOrAdmin(req);
    const { searchParams } = new URL(req.url);
    const body = await req.json().catch(() => ({}));
    const kind = parseKind(
      searchParams.get("type") ?? (typeof body?.type === "string" ? body.type : null),
    );
    const force = searchParams.get("force") === "true" || body?.force === true;

    const result = await sendDailyAttendanceReminders({ organizationId, kind, force });
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
