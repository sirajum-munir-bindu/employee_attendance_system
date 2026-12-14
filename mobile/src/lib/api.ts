import { Platform } from "react-native";
import Constants from "expo-constants";
import { clearTokens, getAccessToken, getRefreshToken, saveTokens } from "./storage";

export function getApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }

  // Auto-detect LAN host IP when running via `expo start` on same Wi-Fi
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(":")[0];
    if (host && !host.includes("exp.direct") && !host.includes("expo.dev")) {
      return `http://${host}:3000`;
    }
  }

  if (Platform.OS === "android") {
    return "http://10.0.2.2:3000";
  }
  return "http://localhost:3000";
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let refreshPromise: Promise<string | null> | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorizedHandler = fn;
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) return null;

      const baseUrl = getApiBaseUrl();
      const res = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(baseUrl.includes("loca.lt") ? { "Bypass-Tunnel-Reminder": "true" } : {}),
        },
        body: JSON.stringify({ refreshToken }),
      });

      if (!res.ok) {
        await clearTokens();
        return null;
      }

      const json = (await res.json()) as ApiEnvelope<{
        accessToken: string;
        refreshToken: string;
      }>;
      if (!json.success || !json.data?.accessToken) {
        await clearTokens();
        return null;
      }

      await saveTokens(json.data.accessToken, json.data.refreshToken);
      return json.data.accessToken;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {},
): Promise<ApiEnvelope<T>> {
  const { skipAuth, headers, ...rest } = options;
  const baseUrl = getApiBaseUrl();
  const accessToken = skipAuth ? null : await getAccessToken();

  const makeFetch = async (token: string | null) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    try {
      return await fetch(`${baseUrl}${path}`, {
        ...rest,
        signal: controller.signal,
        headers: {
          ...(rest.body ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(baseUrl.includes("loca.lt") ? { "Bypass-Tunnel-Reminder": "true" } : {}),
          ...(headers ?? {}),
        },
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new ApiError(
          408,
          "TIMEOUT",
          `Cannot reach server at ${baseUrl}. Make sure backend is running and firewall allows port 3000.`,
        );
      }
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        `Network error connecting to ${baseUrl}. Check Wi-Fi and backend status.`,
      );
    } finally {
      clearTimeout(timeoutId);
    }
  };

  let res = await makeFetch(accessToken);

  if (res.status === 401 && !skipAuth && !path.startsWith("/api/auth/")) {
    const newAccessToken = await refreshAccessToken();
    if (newAccessToken) {
      res = await makeFetch(newAccessToken);
    } else {
      onUnauthorizedHandler?.();
      throw new ApiError(401, "UNAUTHORIZED", "Session expired. Please sign in again.");
    }
  }

  const json = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!json) {
    throw new ApiError(
      res.status,
      "INVALID_RESPONSE",
      `Server at ${baseUrl} returned HTTP ${res.status || "error"} (non-JSON). Check that the backend tunnel and Next.js server are active.`,
    );
  }
  if (!res.ok || !json.success) {
    throw new ApiError(
      res.status,
      json.error?.code || "REQUEST_FAILED",
      json.error?.message || "Request failed",
      json.error?.details,
    );
  }
  return json;
}
