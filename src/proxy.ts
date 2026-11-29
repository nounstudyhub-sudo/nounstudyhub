import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "@/lib/admin-session";
import { getPublicOrigin } from "@/lib/public-origin";

const canonicalOrigin = "https://nounstudyhub.online";
const missingConfigurationMessage = "Supabase session refresh is disabled: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).";
let missingConfigurationWarningShown = false;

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

    const hasValidAdminSession = await verifyAdminSessionToken(
      request.cookies.get(ADMIN_SESSION_COOKIE)?.value,
      process.env.ADMIN_SESSION_SECRET?.trim(),
    );

    if (isAdminLogin) {
      return hasValidAdminSession
        ? NextResponse.redirect(new URL("/admin", publicOrigin))
        : NextResponse.next();
    }

    if (!hasValidAdminSession) {
      if (isAdminApi) return NextResponse.json({ error: "Admin access required." }, { status: 401 });
      return NextResponse.redirect(new URL("/admin/login", publicOrigin));
    }
    return NextResponse.next();
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const isProtectedAppPage = [
    "/dashboard",
    "/student",
  ].some((route) => pathname === route || pathname.startsWith(`${route}/`));
  const isProfileCompletionPage = pathname === "/"
    || isProtectedAppPage
    || [
      "/profile",
      "/mock",
      "/study-assistant",
      "/requests",
      "/leaderboard",
      "/courses",
      "/study-materials",
    ].some((route) => pathname === route || pathname.startsWith(`${route}/`));
  const isProfileCompletionApi = [
    "/api/dashboard",
    "/api/courses",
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
  const isAuthPage = pathname === "/login"
    || pathname === "/signup"
    || pathname === "/auth/login"
    || pathname === "/auth/signup";
  const isOnboardingPage = pathname === "/onboarding" || pathname.startsWith("/onboarding/");

  if ((!supabaseUrl || !supabasePublishableKey) && !missingConfigurationWarningShown) {
    console.warn(missingConfigurationMessage);
    missingConfigurationWarningShown = true;
  }

  let response = NextResponse.next({ request });
  let user: { id: string } | null = null;
  let authLookupFailed = false;
  let profile: { username: string | null; matric_number: string | null; role: string | null } | null = null;
  let profileLookupFailed = false;

  if (supabaseUrl && supabasePublishableKey) {
    try {
      const supabase = createServerClient(supabaseUrl, supabasePublishableKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => {
              request.cookies.set(name, value);
            });
            response = NextResponse.next({ request });
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, options);
            });
          },
        },
      });

      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        user = authData.user;
        authLookupFailed = Boolean(authError && authError.name !== "AuthSessionMissingError");
      } catch (error) {
        console.error(`[middleware] Could not verify Supabase session: ${error instanceof Error ? error.name : "unknown error"}`);
        authLookupFailed = true;
      }

      if (user && (isAuthPage || isOnboardingPage || isProfileCompletionPage || isProfileCompletionApi)) {
        try {
          const { data, error } = await supabase
            .from("profiles")
            .select("username, matric_number, role")
            .eq("id", user.id)
            .maybeSingle();
          profile = data;
          profileLookupFailed = Boolean(error);
        } catch (error) {
          console.error(`[middleware] Could not load Supabase profile: ${error instanceof Error ? error.name : "unknown error"}`);
          profileLookupFailed = true;
        }
      }
    } catch (error) {
      console.error(`[middleware] Could not initialize Supabase session check: ${error instanceof Error ? error.name : "unknown error"}`);
      authLookupFailed = true;
    }
  }

  const withRefreshedCookies = (redirectResponse: NextResponse) => {
    response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
    return redirectResponse;
  };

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
    return withRefreshedCookies(NextResponse.redirect(destination));
  }

  if (isProtectedAppPage && (authLookupFailed || !user)) {
    return withRefreshedCookies(NextResponse.redirect(new URL("/login", publicOrigin)));
  }

  if (user && (isProfileCompletionPage || isProfileCompletionApi) && !isOnboardingPage) {
    if (profileLookupFailed) {
      return withRefreshedCookies(new NextResponse("Could not verify your account profile.", { status: 503 }));
    }
    const isAdmin = profile?.role === "super_admin" || profile?.role === "content_admin";
    const hasStudentProfile = Boolean(profile?.username?.trim() && profile.matric_number?.trim());
    if (!isAdmin && !hasStudentProfile) {
      if (isProfileCompletionApi) {
        return withRefreshedCookies(NextResponse.json({
          error: "Complete your student profile before continuing.",
          redirectTo: "/onboarding",
        }, { status: 403 }));
      }
      return withRefreshedCookies(NextResponse.redirect(new URL("/onboarding", publicOrigin)));
    }
  }

  if (isOnboardingPage) {
    if (!user) {
      return withRefreshedCookies(NextResponse.redirect(new URL("/login", publicOrigin)));
    }
    if (profileLookupFailed) {
      return withRefreshedCookies(new NextResponse("Could not verify your account profile.", { status: 503 }));
    }
    if (profile?.role === "super_admin" || profile?.role === "content_admin") {
      return withRefreshedCookies(NextResponse.redirect(new URL("/admin/dashboard", publicOrigin)));
    }
    if (profile?.username?.trim() && profile.matric_number?.trim()) {
      return withRefreshedCookies(NextResponse.redirect(new URL("/dashboard", publicOrigin)));
    }
  }

  if (isAuthPage && user && request.nextUrl.searchParams.get("error") !== "oauth_callback_failed") {
    if (profileLookupFailed) {
      return withRefreshedCookies(new NextResponse("Could not verify your account profile.", { status: 503 }));
    }
    const destination = profile?.role === "super_admin" || profile?.role === "content_admin"
      ? "/admin/dashboard"
      : profile?.username && profile.matric_number
        ? "/"
        : "/onboarding";
    return withRefreshedCookies(NextResponse.redirect(new URL(destination, publicOrigin)));
  }

  return response;
}

export const config = {
  matcher: [
    "/",
    "/((?!_next/static|_next/image|_next/data|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:avif|bmp|css|csv|eot|gif|ico|jpeg|jpg|js|map|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|webm|webp|woff|woff2)$).*)",
  ],
};
