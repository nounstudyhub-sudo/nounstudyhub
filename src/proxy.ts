import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "@/lib/admin-session";
import { APP_SESSION_COOKIE } from "@/lib/auth/constants";
import { getPublicOrigin } from "@/lib/public-origin";

const canonicalOrigin = "https://nounstudyhub.online";

async function verifySupabaseAdminSession(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  let response = NextResponse.next({ request });

  if (!supabaseUrl || !supabasePublishableKey) return { isAdmin: false, response };

  try {
    const supabase = createServerClient(supabaseUrl, supabasePublishableKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    });
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) return { isAdmin: false, response };

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (profileError) {
      console.error(`[proxy] Could not verify Supabase admin role (${profileError.code}).`);
      return { isAdmin: false, response };
    }
    return { isAdmin: profile?.role === "super_admin", response };
  } catch (error) {
    console.error(`[proxy] Could not verify Supabase admin session (${error instanceof Error ? error.name : "unknown error"}).`);
    return { isAdmin: false, response };
  }
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const publicOrigin = getPublicOrigin(request);

  if (request.method === "GET" && pathname === "/" && request.nextUrl.searchParams.has("code")) {
    const callbackUrl = new URL("/auth/callback", publicOrigin);
    callbackUrl.search = request.nextUrl.search;
    return NextResponse.redirect(callbackUrl);
  }

  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const isAdminLogin = pathname === "/admin/login";
  const isAdminApi = pathname === "/api/admin" || pathname.startsWith("/api/admin/");

  if (isAdminPage || isAdminApi) {
    const isPublicAdminApi = pathname === "/api/admin/login" || pathname === "/api/admin/logout";
    if (isPublicAdminApi) return NextResponse.next();

    let hasValidAdminSession = await verifyAdminSessionToken(
      request.cookies.get(ADMIN_SESSION_COOKIE)?.value,
      process.env.ADMIN_SESSION_SECRET?.trim(),
    );
    let adminResponse = NextResponse.next({ request });
    if (!hasValidAdminSession) {
      const supabaseAdmin = await verifySupabaseAdminSession(request);
      hasValidAdminSession = supabaseAdmin.isAdmin;
      adminResponse = supabaseAdmin.response;
    }

    if (isAdminLogin) {
      if (!hasValidAdminSession) return NextResponse.next();
      const redirectResponse = NextResponse.redirect(new URL("/admin", publicOrigin));
      adminResponse.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
      return redirectResponse;
    }

    if (!hasValidAdminSession) {
      if (isAdminApi) return NextResponse.json({ error: "Admin access required." }, { status: 401 });
      return NextResponse.redirect(new URL("/admin/login", publicOrigin));
    }
    return adminResponse;
  }

  const isProtectedAppPage = [
    "/dashboard",
    "/student",
    "/profile",
    "/mock",
    "/study-assistant",
    "/requests",
    "/leaderboard",
    "/study-materials",
  ].some((route) => pathname === route || pathname.startsWith(`${route}/`));
  const isProtectedAppApi = [
    "/api/dashboard",
    "/api/profile",
    "/api/mock",
    "/api/study-assistant",
    "/api/ai",
    "/api/study-progress",
    "/api/requests",
    "/api/leaderboard",
    "/api/notifications",
    "/api/generate-practice",
  ].some((route) => pathname === route || pathname.startsWith(`${route}/`));

  const forwardedProtocol = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    .trim()
    .toLowerCase();
  const isHttp = request.nextUrl.protocol === "http:" || forwardedProtocol === "http";
  const hostname = request.nextUrl.hostname.toLowerCase();
  const isLocalhost = hostname === "localhost"
    || hostname === "127.0.0.1"
    || hostname === "::1"
    || hostname.endsWith(".localhost");

  if (isHttp && !isLocalhost) {
    const destination = new URL(
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
      canonicalOrigin,
    );
    return NextResponse.redirect(destination);
  }

  const hasAppSessionCookie = Boolean(request.cookies.get(APP_SESSION_COOKIE)?.value);
  if (isProtectedAppPage && !hasAppSessionCookie) {
    return NextResponse.redirect(new URL("/login", publicOrigin));
  }
  if (isProtectedAppApi && !hasAppSessionCookie) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  return NextResponse.next({ request });
}

export const config = {
  matcher: [
    "/",
    "/((?!_next/static|_next/image|_next/data|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:avif|bmp|css|csv|eot|gif|ico|jpeg|jpg|js|map|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|webm|webp|woff|woff2)$).*)",
  ],
};
