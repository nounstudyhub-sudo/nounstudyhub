"use client";

import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AuthPageFrame from "../auth-page-frame";
import PasswordInput from "../password-input";
import { createClient } from "@/lib/supabase/client";
import { getSafeStudentRedirect } from "@/lib/auth/redirect";

type LoginResult = {
  error?: string;
  ok?: boolean;
  requiresEmail?: boolean;
  redirectTo?: string;
  user?: { email?: string | null };
};

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [emailLinkStep, setEmailLinkStep] = useState(searchParams.get("linkEmail") === "1");
  const [linkEmail, setLinkEmail] = useState("");
  const [emailLinkSent, setEmailLinkSent] = useState(false);

  const callbackMessage = searchParams.get("error") === "google"
    ? "Google sign-in could not be completed. Please try again."
    : searchParams.get("error") === "email-in-use"
      ? "That verified email is already linked to another account. Sign in with that account instead."
      : searchParams.get("error") === "oauth_callback_failed"
        ? "Google sign-in could not be completed. Please try again."
        : "";
  const resetMessage = searchParams.get("reset") === "success"
    ? "Your password was updated. Sign in with your new password."
    : "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    let navigating = false;
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          next: searchParams.get("next"),
        }),
      });
      const data = await response.json().catch(() => ({})) as LoginResult;
      if (!response.ok) throw new Error(data.error || "Invalid username or password.");
      if (data.requiresEmail) {
        setLinkEmail(data.user?.email ?? "");
        setEmailLinkSent(false);
        setEmailLinkStep(true);
        return;
      }
      if (!data.ok || !data.redirectTo || getSafeStudentRedirect(data.redirectTo) !== data.redirectTo) {
        throw new Error("Could not determine where to continue after sign-in.");
      }
      navigating = true;
      router.replace(data.redirectTo);
      router.refresh();
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Could not sign in.");
    } finally {
      if (!navigating) setBusy(false);
    }
  }

  async function submitEmailLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/link-email", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: linkEmail.trim() }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error || "Could not send the verification email.");
      setEmailLinkSent(true);
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : "Could not send the verification email.");
    } finally {
      setBusy(false);
    }
  }

  async function continueWithGoogle() {
    setError("");
    setBusy(true);
    try {
      const supabase = createClient();
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      const next = getSafeStudentRedirect(searchParams.get("next"));
      if (next) callbackUrl.searchParams.set("next", next);
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callbackUrl.toString() },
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
          <div className="auth-inline-link"><Link href="/forgot-password">Forgot password?</Link></div>
          <button className="button full-button" type="submit" disabled={busy}>{busy ? "Logging in…" : "Log in →"}</button>
        </form>
      </>
    ) : (
      <form className="auth-form legacy-email-link-form" onSubmit={(event) => void submitEmailLink(event)}>
        <div>
          <h2>Link Email to Upgrade Account</h2>
          <p>Verify ownership of an email address. Your existing password and study history will be kept.</p>
        </div>
        <label>Email address<input autoComplete="email" type="email" required maxLength={254} value={linkEmail} onChange={(event) => setLinkEmail(event.target.value)} placeholder="example@gmail.com" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {emailLinkSent && <p className="form-success" role="status">Check your inbox and open the verification link in this browser to finish linking your email.</p>}
        <button className="button full-button" type="submit" disabled={busy}>{busy ? "Sending verification…" : "Verify email →"}</button>
        <button className="button button-secondary full-button" type="button" disabled={busy} onClick={() => {
          setEmailLinkStep(false);
          setEmailLinkSent(false);
          setError("");
        }}>Back to log in</button>
      </form>
    )}
    <div className="auth-switch login-auth-switch">
      <p>Doesn&apos;t have an account? <Link href="/signup">Create Account</Link></p>
    </div>
  </AuthPageFrame>;
}

export default function LoginPage() {
  return <Suspense fallback={<main className="auth-page" role="status">Loading sign-in…</main>}>
    <LoginForm />
  </Suspense>;
}
