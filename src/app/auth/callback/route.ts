import { NextResponse } from "next/server";
import { getLegacyCurrentUser } from "@/lib/auth";
import { syncSupabaseStudent } from "@/lib/supabase-auth";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const isPasswordRecovery = url.searchParams.get("next") === "/reset-password";

  if (!code) {
    return NextResponse.redirect(new URL("/login?error=callback", url.origin));
  }

  try {
    const supabase = await createClient();
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) {
      return NextResponse.redirect(new URL("/login?error=callback", url.origin));
    }

    if (isPasswordRecovery) {
      return NextResponse.redirect(new URL("/reset-password?recovery=1", url.origin));
    }

    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return NextResponse.redirect(new URL("/login?error=callback", url.origin));
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("username, matric_number, phone, role")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (profileError) {
      console.error(`[auth-callback] Could not load the Supabase profile (${profileError.code}).`);
      return NextResponse.redirect(new URL("/login?error=profile", url.origin));
    }

    const isAdmin = profile?.role === "super_admin" || profile?.role === "content_admin";
    const legacyUser = await getLegacyCurrentUser();
    const result = await syncSupabaseStudent(authData.user, profile, legacyUser);
    if (isAdmin) {
      if (result.status === "conflict") {
        console.warn("[auth-callback] Admin profile could not be linked to an unambiguous MongoDB user.");
      }
      return NextResponse.redirect(new URL("/admin/dashboard", url.origin));
    }

    if (!profile?.username?.trim() || !profile.matric_number?.trim()) {
      return NextResponse.redirect(new URL("/onboarding", url.origin));
    }

    if (result.status === "incomplete") {
      return NextResponse.redirect(new URL("/onboarding", url.origin));
    }
    if (result.status === "conflict") {
      const { error: signoutError } = await supabase.auth.signOut();
      if (signoutError) {
        console.error(`[auth-callback] Could not clear an unlinked Supabase session (${signoutError.name}).`);
      }
      return NextResponse.redirect(new URL("/auth/signup?error=account-conflict", url.origin));
    }
    return NextResponse.redirect(new URL("/", url.origin));
  } catch (error) {
    console.error(`[auth-callback] Could not complete sign-in (${error instanceof Error ? error.name : "unknown error"}).`);
    return NextResponse.redirect(new URL("/login?error=callback", url.origin));
  }
}
