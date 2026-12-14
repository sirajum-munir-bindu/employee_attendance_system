import { NextRequest, NextResponse } from "next/server";

function getAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  const raw = process.env.CORS_ALLOWED_ORIGINS || "http://localhost:8081,http://localhost:19006,http://localhost:3000";
  const allowed = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (allowed.includes("*") || allowed.includes(origin)) {
    return origin;
  }
  if (process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+)(:\d+)?$/.test(origin)) {
    return origin;
  }
  return null;
}

export function middleware(req: NextRequest) {
  const origin = req.headers.get("origin");
  const allowedOrigin = getAllowedOrigin(origin);

  if (req.method === "OPTIONS" && req.nextUrl.pathname.startsWith("/api/")) {
    const res = new NextResponse(null, { status: 204 });
    if (allowedOrigin) {
      res.headers.set("Access-Control-Allow-Origin", allowedOrigin);
      res.headers.set("Access-Control-Allow-Credentials", "true");
    }
    res.headers.set("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
    res.headers.set("Access-Control-Max-Age", "86400");
    return res;
  }

  const res = NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/") && allowedOrigin) {
    res.headers.set("Access-Control-Allow-Origin", allowedOrigin);
    res.headers.set("Access-Control-Allow-Credentials", "true");
  }
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return res;
}

export const config = {
  matcher: ["/api/:path*", "/admin/:path*", "/super-admin/:path*", "/login"],
};
