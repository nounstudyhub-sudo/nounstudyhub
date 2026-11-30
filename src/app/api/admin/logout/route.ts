import { NextResponse } from "next/server";
import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/admin-session";

export async function POST() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (supabaseUrl && supabaseKey) {
    const supabase = await createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError && authError.name !== "AuthSessionMissingError") {
      console.error(`[admin-logout] Could not verify Supabase session (${authError.name}).`);
      return NextResponse.json({ error: "Could not sign out. Please try again." }, { status: 503 });
    }
    if (authData.user) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", authData.user.id)
        .maybeSingle();
      if (profileError) {
        console.error(`[admin-logout] Could not verify Supabase admin role (${profileError.code}).`);
        return NextResponse.json({ error: "Could not sign out. Please try again." }, { status: 503 });
      }
      if (profile?.role === "super_admin") {
        const { error } = await supabase.auth.signOut();
        if (error) {
          console.error(`[admin-logout] Could not clear Supabase admin session (${error.name}).`);
          return NextResponse.json({ error: "Could not sign out. Please try again." }, { status: 503 });
        }
      }
    }
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}
