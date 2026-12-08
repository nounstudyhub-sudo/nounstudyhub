"use client";

import Link from "next/link";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import AuthPageFrame from "../auth/auth-page-frame";
import PasswordInput from "../auth/password-input";
import { createClient } from "@/lib/supabase/client";

type RecoveryStatus = "checking" | "active" | "invalid";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const isRecoveryRedirect = searchParams.get("recovery") === "1";
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatus>("checking");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!isRecoveryRedirect) return () => { active = false; };

    const supabase = createClient();
    supabase.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (active) setRecoveryStatus(!sessionError && data.session ? "active" : "invalid");
      })
      .catch(() => {
        if (active) setRecoveryStatus("invalid");
      });

    return () => { active = false; };
  }, [isRecoveryRedirect]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session) {
        setRecoveryStatus("invalid");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw updateError;
      window.location.assign("/login?reset=success");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update your password. Request a new reset link.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthPageFrame
    kicker="ACCOUNT RECOVERY"
    title="Create a new password."
    subtitle="Choose a new password with at least 8 characters."
  >
    {!isRecoveryRedirect || recoveryStatus === "invalid" ? (
      <div className="auth-form">
        <p className="form-error" role="alert">This reset link has expired or is invalid.</p>
        <Link className="button full-button" href="/forgot-password">Request a new link</Link>
      </div>
    ) : recoveryStatus === "checking" ? (
      <p className="auth-sub" role="status">Verifying your password reset link…</p>
    ) : (
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        <label>New password<PasswordInput
          autoComplete="new-password"
          required
          minLength={8}
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        /></label>
        <label>Confirm new password<PasswordInput
          autoComplete="new-password"
          required
          minLength={8}
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button full-button" type="submit" disabled={busy}>{busy ? "Updating password..." : "Update password"}</button>
      </form>
    )}
    <div className="auth-switch"><p><Link href="/login">← Back to log in</Link></p></div>
  </AuthPageFrame>;
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<main className="auth-page" role="status">Verifying your password reset link…</main>}>
    <ResetPasswordForm/>
  </Suspense>;
}
