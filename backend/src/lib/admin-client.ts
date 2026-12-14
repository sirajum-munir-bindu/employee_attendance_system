export interface ApiResponse<T> {
  success: boolean;
  data: T;
  meta?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

async function parseApiResponse<T>(res: Response): Promise<ApiResponse<T>> {
  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!res.ok || !json?.success) {
    const details = json?.error?.details;
    let detailMsg = "";
    if (details && typeof details === "object") {
      const entries = Object.entries(details as Record<string, unknown>);
      for (const [field, val] of entries) {
        if (Array.isArray(val) && typeof val[0] === "string") {
          detailMsg = `${field}: ${val[0]}`;
          break;
        }
      }
    }
    const baseMsg = json?.error?.message || `Request failed (HTTP ${res.status})`;
    throw new Error(detailMsg && !baseMsg.includes(detailMsg) ? `${baseMsg} (${detailMsg})` : baseMsg);
  }
  return json;
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshSessionCookie(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = fetch("/api/auth/refresh", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<ApiResponse<T>> {
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401 && !url.includes("/api/auth/")) {
    const refreshed = await refreshSessionCookie();
    if (refreshed) {
      const retry = await fetch(url, {
        ...init,
        credentials: "include",
        headers: {
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
          ...(init?.headers ?? {}),
        },
      });
      return parseApiResponse<T>(retry);
    }
  }

  return parseApiResponse<T>(res);
}

export function formatMinutesToHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}
