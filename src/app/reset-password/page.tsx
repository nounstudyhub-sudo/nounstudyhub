"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import AuthPageFrame from "../auth/auth-page-frame";
import PasswordInput from "../auth/password-input";
import { createClient } from "@/lib/supabase/client";

type Mode = "request" | "sent" | "update";

export default function ResetPasswordPage() {
  const [mode, setMode] = useState<Mode>("request");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setMode("update");
    });
    if (new URLSearchParams(window.location.search).get("recovery") === "1") {
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) setMode("update");
        else setError("This reset link has expired. Request a new one.");
      });
    }
    return () => subscription.unsubscribe();
  }, []);

  async function requestReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: requestError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?next=%2Freset-password`,
      });
      if (requestError) throw requestError;
      setMode("sent");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not send a reset link.");
    } finally {
      setBusy(false);
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirmPassword) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      const { error: signoutError } = await supabase.auth.signOut();
      if (signoutError) throw signoutError;
      window.location.assign("/auth/login?reset=success");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update your password.");
      setBusy(false);
    }
  }

  return <AuthPageFrame
    kicker="ACCOUNT RECOVERY"
    title={mode === "request" ? "Reset your password." : mode === "sent" ? "Check your inbox." : "Choose a new password."}
    subtitle={mode === "request"
      ? "Enter your registered email address and we’ll send you a password reset link."
      : mode === "sent"
        ? `If ${email} is registered, a reset link is on its way. Open it in the same browser.`
        : "Choose a password with at least 8 characters."}
  >
    {mode === "request" && <form className="auth-form" onSubmit={(event) => void requestReset(event)}>
      <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="example@gmail.com" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button full-button" type="submit" disabled={busy}>{busy ? "Sending link…" : "Send reset link"}</button>
    </form>}
    {mode === "sent" && <div className="auth-form">
      <p className="form-success" role="status">If that account exists, you will receive an email with a secure reset link.</p>
      <button className="button button-secondary full-button" type="button" onClick={() => setMode("request")}>Use a different email</button>
    </div>}
    {mode === "update" && <form className="auth-form" onSubmit={(event) => void updatePassword(event)}>
      <label>New password<PasswordInput autoComplete="new-password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label>Confirm new password<PasswordInput autoComplete="new-password" required minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button full-button" type="submit" disabled={busy}>{busy ? "Updating password…" : "Update password"}</button>
    </form>}
    <div className="auth-switch"><p><Link href="/login">← Back to log in</Link></p></div>
  </AuthPageFrame>;
}
