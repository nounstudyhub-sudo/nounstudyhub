import { NextResponse } from "next/server";
import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { getCurrentUser } from "@/lib/auth";
import {
  PENDING_IDENTITY_COOKIE,
  createPendingIdentityToken,
  pendingIdentityCookieOptions,
} from "@/lib/auth/pending-identity";
import { getPublicOrigin } from "@/lib/public-origin";
import { createClient } from "@/lib/supabase/server";

export async function handleEmailLinkRequest(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Sign in before linking an email address." }, { status: 401 });

    const body = await request.json() as Record<string, unknown>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    await connectToDatabase();
    const owner = await User.findOne({ email }).collation({ locale: "en", strength: 2 }).select("_id").lean();
    if (owner && owner._id.toString() !== user.id) {
      return NextResponse.json({ error: "That email is already linked to another account." }, { status: 409 });
    }
    if (user.email === email && user.emailVerified) {
      return NextResponse.json({ message: "That email is already verified on your account." });
    }

    const token = createPendingIdentityToken({
      kind: "email-link",
      email,
      mongoUserId: user.id,
      ...(user.supabaseUserId ? { supabaseUserId: user.supabaseUserId } : {}),
    });
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${getPublicOrigin(request)}/auth/callback?next=email-link`,
        shouldCreateUser: true,
      },
    });
    if (error) {
      console.error("[auth-email-link] Supabase could not send the verification link:", error);
      return NextResponse.json({ error: "Could not send the verification email. Please try again." }, { status: 503 });
    }

    const response = NextResponse.json({
      message: "We sent a verification link. Open it in this browser to finish linking your email.",
    }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(PENDING_IDENTITY_COOKIE, token, pendingIdentityCookieOptions());
    return response;
  } catch (error) {
    console.error("[auth-email-link] Could not start email verification:", error);
    return NextResponse.json({ error: "Could not send the verification email. Please try again." }, { status: 503 });
  }
}
