import { NextResponse } from "next/server";
import { ZodError } from "zod";

export interface ApiMeta {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
}

export function ok<T>(data: T, meta?: ApiMeta, status = 200) {
  return NextResponse.json(
    {
      success: true,
      data,
      ...(meta ? { meta } : {}),
    },
    { status },
  );
}

export function created<T>(data: T) {
  return ok(data, undefined, 201);
}

export function apiError(
  message: string,
  status: number,
  code: string,
  details?: unknown,
  headers?: Record<string, string>,
) {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status, headers },
  );
}

export function badRequest(message: string, details?: unknown) {
  return apiError(message, 400, "BAD_REQUEST", details);
}

export function unauthorized(message = "Authentication required") {
  return apiError(message, 401, "UNAUTHORIZED");
}

export function forbidden(message = "You do not have permission to perform this action") {
  return apiError(message, 403, "FORBIDDEN");
}

export function notFound(message = "Resource not found") {
  return apiError(message, 404, "NOT_FOUND");
}

export function conflict(message: string, details?: unknown) {
  return apiError(message, 409, "CONFLICT", details);
}

export function tooManyRequests(message = "Too many requests. Please try again later.", retryAfterSeconds = 60) {
  return apiError(message, 429, "RATE_LIMITED", undefined, {
    "Retry-After": String(retryAfterSeconds),
  });
}

export class HttpError extends Error {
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

export function handleApiError(err: unknown) {
  if (err instanceof HttpError) {
    return apiError(err.message, err.status, err.code, err.details);
  }
  if (err instanceof ZodError) {
    return badRequest("Validation failed", err.flatten().fieldErrors);
  }
  console.error("Unhandled API Error:", err);
  return apiError("Internal server error", 500, "INTERNAL_ERROR");
}

export function parsePagination(searchParams: URLSearchParams, defaultLimit = 20, maxLimit = 100) {
  const pageRaw = Number(searchParams.get("page") ?? "1");
  const limitRaw = Number(searchParams.get("limit") ?? String(defaultLimit));
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  const limit =
    Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(Math.floor(limitRaw), maxLimit) : defaultLimit;
  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
}
