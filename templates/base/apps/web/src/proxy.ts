import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Optional password protection for the whole app (pages and /api), with HTTP Basic auth.
 * It turns on when both AUTH_USERNAME and AUTH_PASSWORD are set (read on every request,
 * so the same build works with or without it). Use it for private deployments, staging
 * or demos; it is not a user-account system. Always serve it over HTTPS.
 *
 * Next.js runs this file before every request matched by `config.matcher` below.
 */
export function proxy(request: NextRequest): NextResponse {
  const username = process.env.AUTH_USERNAME ?? "";
  const password = process.env.AUTH_PASSWORD ?? "";
  if (!username || !password) return NextResponse.next(); // protection off

  if (hasValidCredentials(request.headers.get("authorization"), username, password)) return NextResponse.next();

  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "www-authenticate": 'Basic realm="__PROJECT_NAME__", charset="UTF-8"' },
  });
}

export const config = {
  // Everything except Next.js assets and the health check (load balancers call it without a password).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/health).*)"],
};

/** Compares in constant time; hashing first makes both sides the same length. */
export function hasValidCredentials(header: string | null, username: string, password: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const expected = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
  return timingSafeEqual(digest(header ?? ""), digest(expected));
}
