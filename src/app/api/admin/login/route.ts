import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_DURATION_SECONDS,
  createAdminSessionToken,
} from "@/lib/admin-session";

export const runtime = "nodejs";

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const failedAttempts = new Map<string, { count: number; resetAt: number }>();
const genericFailure = () => NextResponse.json({ error: "Invalid credentials" }, { status: 401 });

function configuredValue(value: string | undefined) {
  return value?.trim() ?? "";
}

function constantTimeEqual(actual: string, expected: string) {
  const actualBytes = Buffer.from(actual, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  const length = Math.max(actualBytes.length, expectedBytes.length, 1);
  const actualBuffer = Buffer.alloc(length);
  const expectedBuffer = Buffer.alloc(length);
  actualBytes.copy(actualBuffer);
  expectedBytes.copy(expectedBuffer);
  const matches = timingSafeEqual(actualBuffer, expectedBuffer);
  return matches && actualBytes.length === expectedBytes.length;
}

function requestIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")?.trim()
    || "unknown";
}

export async function POST(request: Request) {
  const now = Date.now();
  const ip = requestIp(request);
  const attempts = failedAttempts.get(ip);
  if (attempts && attempts.resetAt <= now) failedAttempts.delete(ip);
  else if (attempts && attempts.count >= MAX_FAILED_ATTEMPTS) return genericFailure();

  const configuredUsername = configuredValue(process.env.ADMIN_USERNAME);
  const configuredPassword = configuredValue(process.env.ADMIN_PASSWORD);
  const sessionSecret = configuredValue(process.env.ADMIN_SESSION_SECRET);
  let body: { username?: unknown; password?: unknown };
  try {
    body = await request.json() as { username?: unknown; password?: unknown };
  } catch {
    body = {};
  }

  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const expectedUsername = configuredUsername.toLowerCase();
  const usernameMatches = constantTimeEqual(username, expectedUsername);
  const passwordMatches = constantTimeEqual(password, configuredPassword);
  if (!configuredUsername || !configuredPassword || !sessionSecret || !usernameMatches || !passwordMatches) {
    const current = failedAttempts.get(ip);
    failedAttempts.set(ip, {
      count: current && current.resetAt > now ? current.count + 1 : 1,
      resetAt: current && current.resetAt > now ? current.resetAt : now + RATE_LIMIT_WINDOW_MS,
    });
    return genericFailure();
  }

  try {
    const token = await createAdminSessionToken(sessionSecret, now);
    failedAttempts.delete(ip);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: ADMIN_SESSION_DURATION_SECONDS,
      secure: process.env.NODE_ENV === "production",
    });
    return response;
  } catch (error) {
    console.error(`[admin-login] Could not create admin session (${error instanceof Error ? error.name : "unknown error"}).`);
    return genericFailure();
  }
}
