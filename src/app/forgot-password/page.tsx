"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import AuthPageFrame from "../auth/auth-page-frame";
import { createClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      const supabase = createClient();
      const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || window.location.origin).replace(/\/$/, "");
      const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${siteUrl}/auth/callback?next=/reset-password`,
      });
      if (recoveryError) throw recoveryError;
      setSent(true);
    } catch {
      setError("We couldn't send the reset email. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthPageFrame
    kicker="ACCOUNT RECOVERY"
    title="Reset your password."
    subtitle="Enter your registered email address and we'll send you a link to reset your password."
  >
    <form className="auth-form" onSubmit={(event) => void submit(event)}>
      <label>Email address<input
        autoComplete="email"
        type="email"
        placeholder="you@example.com"
        required
        maxLength={254}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {sent && <p className="form-success" role="status">If an account exists for that email, we&apos;ve sent a password reset link. Check your inbox and spam folder.</p>}
      <button className="button full-button" type="submit" disabled={busy}>{busy ? "Sending reset link..." : "Send reset link"}</button>
    </form>
    <div className="auth-switch"><p><Link href="/login">← Back to log in</Link></p></div>
  </AuthPageFrame>;
}
