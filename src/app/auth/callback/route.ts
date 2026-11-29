import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getLegacyCurrentUser } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { syncSupabaseStudent } from "@/lib/supabase-auth";
import { getPublicOrigin } from "@/lib/public-origin";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = getPublicOrigin(request);
  const code = url.searchParams.get("code");
  const isPasswordRecovery = url.searchParams.get("next") === "/reset-password";

  let supabaseResponse = NextResponse.next({ request });
  const redirectWithCookies = (destination: URL) => {
    const response = NextResponse.redirect(destination);
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  };
  const unavailableResponse = (message = "We couldn't complete sign-in. Please try again.") => {
    const response = new NextResponse(message, { status: 503 });
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  };
  const errorRedirect = (message: string) => {
    const destination = new URL("/login", origin);
    destination.searchParams.set("error", "oauth_callback_failed");
    destination.searchParams.set("message", message);
    return redirectWithCookies(destination);
  };

  if (!code) {
    return new NextResponse("The sign-in link is missing its authorization code.", { status: 400 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseKey) {
    console.error("[auth-callback] Supabase server configuration is missing.");
    return unavailableResponse("Sign-in is temporarily unavailable. Please try again later.");
  }

  try {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options);
          });
        },
      },
    });

    let exchangeData;
    try {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        console.error(`[auth-callback] Code exchange failed (${error.name}).`);
        return errorRedirect("We couldn't complete sign-in. Please try again.");
      }
      exchangeData = data;
    } catch (error) {
      console.error(`[auth-callback] Code exchange threw (${error instanceof Error ? error.name : "unknown error"}).`);
      return errorRedirect("We couldn't complete sign-in. Please try again.");
    }

    if (isPasswordRecovery) {
      return redirectWithCookies(new URL("/reset-password?recovery=1", origin));
    }

    const authUser = exchangeData.user;
    if (!authUser) {
      console.error("[auth-callback] Code exchange completed without returning a user.");
      return unavailableResponse("We couldn't verify your sign-in. Please try again.");
    }

    const admin = createSupabaseAdminClient();
    const { data: existingProfile, error: profileError } = await admin
      .from("profiles")
      .select("username, matric_number, phone, role")
      .eq("id", authUser.id)
      .maybeSingle();
    if (profileError) {
      console.error(`[auth-callback] Could not load the Supabase profile (${profileError.code}).`);
      return unavailableResponse("We couldn't load your account profile. Please try again.");
    }

    let profile = existingProfile;
    if (!profile) {
      const { data: starterProfile, error: starterProfileError } = await admin
        .from("profiles")
        .upsert({
          id: authUser.id,
          email: authUser.email ?? null,
        }, { onConflict: "id" })
        .select("username, matric_number, phone, role")
        .maybeSingle();
      if (starterProfileError || !starterProfile) {
        console.error(`[auth-callback] Could not create a starter profile (${starterProfileError?.code ?? "missing profile"}).`);
        return unavailableResponse("We couldn't load your account profile. Please try again.");
      }
      profile = starterProfile;
    }

    const isAdmin = profile.role === "super_admin" || profile.role === "content_admin";
    if (isAdmin) {
      const legacyUser = await getLegacyCurrentUser();
      const result = await syncSupabaseStudent(authUser, profile, legacyUser);
      if (result.status === "conflict") {
        console.warn("[auth-callback] Admin profile could not be linked to an unambiguous MongoDB user.");
      }
      return redirectWithCookies(new URL("/admin/dashboard", origin));
    }

    if (!profile.username?.trim() || !profile.matric_number?.trim()) {
      return redirectWithCookies(new URL("/onboarding", origin));
    }

    const legacyUser = await getLegacyCurrentUser();
    const result = await syncSupabaseStudent(authUser, profile, legacyUser);
    if (result.status === "incomplete") {
      return redirectWithCookies(new URL("/onboarding", origin));
    }
    if (result.status === "conflict") {
      const { error: signoutError } = await supabase.auth.signOut();
      if (signoutError) {
        console.error(`[auth-callback] Could not clear an unlinked Supabase session (${signoutError.name}).`);
      }
      return redirectWithCookies(new URL("/auth/signup?error=account-conflict", origin));
    }
    return redirectWithCookies(new URL("/dashboard", origin));
  } catch (error) {
    console.error(`[auth-callback] Could not complete sign-in (${error instanceof Error ? error.name : "unknown error"}).`);
    return unavailableResponse();
  }
}
