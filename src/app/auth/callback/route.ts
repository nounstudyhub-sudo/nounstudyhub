import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { createSession, getCurrentUser } from "@/lib/auth";
import {
  PENDING_IDENTITY_COOKIE,
  createPendingIdentityToken,
  pendingIdentityCookieOptions,
  verifyPendingIdentityToken,
} from "@/lib/auth/pending-identity";
import { getPublicOrigin } from "@/lib/public-origin";
import { getStudentRedirect, getSafeStudentRedirect } from "@/lib/auth/redirect";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = getPublicOrigin(request);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next");
  const isRecoveryFlow = next === "/reset-password" || url.searchParams.get("type") === "recovery";
  const redirectTo = getStudentRedirect(next);
  let supabaseResponse = NextResponse.next({ request });

  const redirectWithCookies = (path: string) => {
    const response = NextResponse.redirect(new URL(path, origin));
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  };
  const errorRedirect = () => {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("error", "google");
    const safeNext = getSafeStudentRedirect(next);
    if (safeNext) loginUrl.searchParams.set("next", safeNext);
    const response = NextResponse.redirect(loginUrl);
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  };
  const recoveryErrorRedirect = () => {
    const response = NextResponse.redirect(new URL("/reset-password?expired=1", origin));
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  };

  if (!code) return isRecoveryFlow ? recoveryErrorRedirect() : errorRedirect();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    || process.env.SUPABASE_URL?.trim();
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseKey) {
    console.error("[auth-callback] Supabase identity verification configuration is missing.");
    return isRecoveryFlow ? recoveryErrorRedirect() : errorRedirect();
  }

  try {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options);
          });
        },
      },
    });
    const clearSupabaseIdentitySession = async () => {
      const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
      if (signOutError) console.error("[auth-callback] Could not clear the local Supabase identity session:", signOutError);
    };

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) {
      console.error("[auth-callback] Supabase authorization-code exchange failed:", error);
      return isRecoveryFlow ? recoveryErrorRedirect() : errorRedirect();
    }

    const authUser = data.user;
    if (isRecoveryFlow) {
      return redirectWithCookies("/reset-password?recovery=1");
    }

    const email = authUser.email?.trim().toLowerCase();
    if (!email || !authUser.email_confirmed_at) {
      console.error("[auth-callback] Provider returned an identity without a verified email.", {
        userId: authUser.id,
        hasEmail: Boolean(email),
        emailVerified: Boolean(authUser.email_confirmed_at),
      });
      return errorRedirect();
    }

    await connectToDatabase();

    if (next === "email-link") {
      const pending = verifyPendingIdentityToken(
        request.cookies.get(PENDING_IDENTITY_COOKIE)?.value,
      );
      const currentUser = await getCurrentUser();
      if (
        pending?.kind !== "email-link"
        || pending.email !== email
        || !currentUser
        || currentUser.id !== pending.mongoUserId
      ) {
        console.error("[auth-callback] Verified email-link identity did not match its signed pending request.");
        return errorRedirect();
      }

      const emailOwner = await User.findOne({ email }).collation({ locale: "en", strength: 2 }).select("_id").lean();
      const identityOwner = await User.findOne({ supabaseUserId: authUser.id }).select("_id").lean();
      if (
        (emailOwner && emailOwner._id.toString() !== pending.mongoUserId)
        || (identityOwner && identityOwner._id.toString() !== pending.mongoUserId)
      ) {
        console.error("[auth-callback] Verified email is already linked to another Mongo user.", {
          userId: pending.mongoUserId,
        });
        return redirectWithCookies("/login?error=email-in-use");
      }

      if (currentUser.supabaseUserId && currentUser.supabaseUserId !== authUser.id) {
        console.error("[auth-callback] Email-link verification returned a different Supabase identity.", {
          mongoUserId: pending.mongoUserId,
        });
        return redirectWithCookies("/login?error=email-in-use");
      }

      const linkResult = await User.updateOne(
        {
          _id: pending.mongoUserId,
          $or: [
            { supabaseUserId: { $exists: false } },
            { supabaseUserId: null },
            { supabaseUserId: "" },
            { supabaseUserId: authUser.id },
          ],
        },
        {
          $set: { email, emailVerified: true, supabaseUserId: authUser.id },
          $addToSet: {
            authProviders: {
              $each: currentUser.passwordHash ? ["email", "password"] : ["email"],
            },
          },
        },
      );
      if (linkResult.matchedCount !== 1) {
        console.error("[auth-callback] Mongo user changed before email verification completed.", {
          mongoUserId: pending.mongoUserId,
        });
        return redirectWithCookies("/login?error=email-in-use");
      }
      await clearSupabaseIdentitySession();
      const response = redirectWithCookies("/dashboard");
      response.cookies.set(PENDING_IDENTITY_COOKIE, "", {
        ...pendingIdentityCookieOptions(),
        maxAge: 0,
      });
      return response;
    }

    const isGoogleIdentity = authUser.identities?.some((identity) => identity.provider === "google")
      || authUser.app_metadata?.provider === "google";
    if (!isGoogleIdentity) {
      console.error("[auth-callback] Callback identity was not provided by Google.", {
        userId: authUser.id,
        provider: authUser.app_metadata?.provider,
      });
      return errorRedirect();
    }

    const emailOwner = await User.findOne({ email }).collation({ locale: "en", strength: 2 });
    let user = await User.findOne({ supabaseUserId: authUser.id });
    if (
      (user && (!user.isActive || user.role !== "student"))
      || (emailOwner && (!emailOwner.isActive || emailOwner.role !== "student"))
    ) {
      console.error("[auth-callback] Refusing Google login for an inactive or non-student Mongo user.", {
        mongoUserId: (user || emailOwner)?._id.toString(),
      });
      return errorRedirect();
    }
    if (user && emailOwner && emailOwner._id.toString() !== user._id.toString()) {
      console.error("[auth-callback] Google identity email belongs to a different Mongo user.", {
        supabaseUserId: authUser.id,
      });
      return redirectWithCookies("/login?error=email-in-use");
    }

    if (!user && emailOwner) {
      if (emailOwner.supabaseUserId && emailOwner.supabaseUserId !== authUser.id) {
        console.error("[auth-callback] Verified email is linked to a different Supabase identity.", {
          mongoUserId: emailOwner._id.toString(),
        });
        return redirectWithCookies("/login?error=email-in-use");
      }
      user = emailOwner;
    }

    if (user) {
      user.email = email;
      user.emailVerified = true;
      user.supabaseUserId = authUser.id;
      user.authProviders = [...new Set([
        ...(user.authProviders ?? []),
        ...(user.passwordHash ? ["password"] : []),
        "google",
      ])];
      await user.save();
      await createSession(user._id.toString());
      await clearSupabaseIdentitySession();
      return redirectWithCookies(redirectTo);
    }

    const pendingToken = createPendingIdentityToken({
      kind: "google",
      email,
      supabaseUserId: authUser.id,
      redirectTo,
    });
    await clearSupabaseIdentitySession();
    const response = redirectWithCookies("/onboarding");
    response.cookies.set(PENDING_IDENTITY_COOKIE, pendingToken, pendingIdentityCookieOptions());
    return response;
  } catch (error) {
    console.error("[auth-callback] Mongo identity linking failed:", error);
    return isRecoveryFlow ? recoveryErrorRedirect() : errorRedirect();
  }
}
