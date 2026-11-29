"use client";

import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import AuthPageFrame from "../auth-page-frame";
import PasswordInput from "../password-input";
import { createClient } from "@/lib/supabase/client";

function SupabaseLoginForm() {
  const searchParams = useSearchParams();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [emailLinkStep, setEmailLinkStep] = useState(false);
  const [linkEmail, setLinkEmail] = useState("");
  const [legacyUpgradeToken, setLegacyUpgradeToken] = useState("");
  const callbackMessage = searchParams.get("error") === "profile"
    ? "Could not load your account profile. Please try again later."
    : searchParams.get("error") === "callback"
      ? "That sign-in link has expired or could not be verified. Please try again."
      : searchParams.get("error") === "oauth_callback_failed"
        ? searchParams.get("message") || "Google sign-in could not be completed. Please try again."
        : "";
  const resetMessage = searchParams.get("reset") === "success"
    ? "Your password was updated. Sign in with your new password."
    : "";

  async function finishSignIn() {
    const syncResponse = await fetch("/api/auth/sync", { method: "POST" });
    const data = await syncResponse.json().catch(() => ({})) as { profileComplete?: boolean; redirectTo?: string; error?: string };
    if (!syncResponse.ok) throw new Error(data.error || "Could not finish signing in.");
    window.location.assign(data.redirectTo || (data.profileComplete ? "/dashboard" : "/onboarding"));
  }

  async function signInWithEmail(email: string) {
    const supabase = createClient();
    const { error: signinError } = await supabase.auth.signInWithPassword({ email, password });
    if (signinError) {
      throw new Error("Your account was upgraded, but sign-in could not be completed. Please log in with your email and password.");
    }
    await finishSignIn();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/supabase-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const loginData = await response.json().catch(() => ({})) as { error?: string };
      if (response.ok) {
        await finishSignIn();
        return;
      }

      const legacyResponse = await fetch("/api/auth/legacy-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const legacyData = await legacyResponse.json().catch(() => ({})) as {
        error?: string;
        requiresEmail?: boolean;
        token?: string;
        upgraded?: boolean;
        email?: string;
      };
      if (!legacyResponse.ok) {
        throw new Error(legacyData.error || loginData.error || "Invalid username or password.");
      }
      if (legacyData.requiresEmail && legacyData.token) {
        setLegacyUpgradeToken(legacyData.token);
        setLinkEmail("");
        setEmailLinkStep(true);
        return;
      }
      if (legacyData.upgraded && legacyData.email) {
        await signInWithEmail(legacyData.email);
        return;
      }
      throw new Error("Could not upgrade this account. Please try again.");
    } catch (signinError) {
      setError(signinError instanceof Error ? signinError.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function submitEmailLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/legacy-upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: legacyUpgradeToken,
          email: linkEmail.trim(),
          password,
        }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; email?: string };
      if (!response.ok || !data.email) throw new Error(data.error || "Could not link that email address.");
      await signInWithEmail(data.email);
    } catch (upgradeError) {
      setError(upgradeError instanceof Error ? upgradeError.message : "Could not link that email address.");
    } finally {
      setBusy(false);
    }
  }

  async function continueWithGoogle() {
    setError("");
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (oauthError) throw oauthError;
    } catch (oauthError) {
      setError(oauthError instanceof Error ? oauthError.message : "Could not start Google sign-in.");
      setBusy(false);
    }
  }

  return <AuthPageFrame
    kicker="WELCOME BACK"
    title="Your next study session is waiting."
    subtitle="Log in with your username, email, or Google account."
    formSideClassName="login-auth-side"
  >
    <button className="button button-secondary full-button" type="button" onClick={() => void continueWithGoogle()} disabled={busy}>
      Continue with Google
    </button>
    {!emailLinkStep ? (
      <>
        <div className="auth-divider"><span />or<span /></div>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <label>Username or Email<input autoComplete="username" type="text" required value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="username or example@gmail.com" /></label>
          <label>Password<PasswordInput autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          {!error && callbackMessage && <p className="form-error" role="alert">{callbackMessage}</p>}
          {resetMessage && <p className="form-success" role="status">{resetMessage}</p>}
          <div className="auth-inline-link"><Link href="/reset-password">Forgot password?</Link></div>
          <button className="button full-button" type="submit" disabled={busy}>{busy ? "Logging in…" : "Log in →"}</button>
        </form>
      </>
    ) : (
      <form className="auth-form legacy-email-link-form" onSubmit={(event) => void submitEmailLink(event)}>
        <div>
          <h2>Link Email to Upgrade Account</h2>
          <p>Enter an email address for your account. Your existing password and study history will be kept.</p>
        </div>
        <label>Email address<input autoComplete="email" type="email" required maxLength={254} value={linkEmail} onChange={(event) => setLinkEmail(event.target.value)} placeholder="example@gmail.com" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button full-button" type="submit" disabled={busy}>{busy ? "Linking account…" : "Link email →"}</button>
        <button className="button button-secondary full-button" type="button" disabled={busy} onClick={() => {
          setEmailLinkStep(false);
          setLegacyUpgradeToken("");
          setError("");
        }}>Back to log in</button>
      </form>
    )}
    <div className="auth-switch login-auth-switch">
      <p>Doesn&apos;t have an account? <Link href="/signup">Create Account</Link></p>
    </div>
  </AuthPageFrame>;
}

export default function SupabaseLoginPage() {
  return <Suspense fallback={<main className="auth-page" role="status">Loading sign-in…</main>}>
    <SupabaseLoginForm />
  </Suspense>;
}
