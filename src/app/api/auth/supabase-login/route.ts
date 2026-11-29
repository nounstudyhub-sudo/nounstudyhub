import { createClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const invalidCredentials = () => Response.json(
  { error: "Invalid username/email or password." },
  { status: 401 },
);

export async function POST(request: Request) {
  try {
    const body = await request.json() as { identifier?: unknown; password?: unknown };
    const identifier = typeof body.identifier === "string" ? body.identifier.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!identifier || !password) {
      return Response.json({ error: "Enter your username or email and password." }, { status: 400 });
    }

    let email = identifier.toLowerCase();
    if (!identifier.includes("@")) {
      const username = identifier.toLowerCase();
      if (!/^[a-z0-9_]{3,40}$/.test(username)) return invalidCredentials();

      let admin;
      try {
        admin = createSupabaseAdminClient();
      } catch {
        console.error("[supabase-login] Username sign-in requires Supabase service-role configuration.");
        return Response.json({ error: "Username sign-in is temporarily unavailable." }, { status: 503 });
      }

      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("email")
        .eq("username", username)
        .maybeSingle();
      if (profileError) {
        console.error(`[supabase-login] Could not resolve username (${profileError.code}).`);
        return Response.json({ error: "Could not verify your login. Please try again." }, { status: 503 });
      }
      if (!profile?.email) return invalidCredentials();
      email = profile.email;
    }

    const supabase = await createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) return invalidCredentials();
    return Response.json({ signedIn: true });
  } catch (error) {
    console.error(`[supabase-login] Could not sign in (${error instanceof Error ? error.name : "unknown"}).`);
    return Response.json({ error: "Could not sign in. Please try again." }, { status: 503 });
  }
}
