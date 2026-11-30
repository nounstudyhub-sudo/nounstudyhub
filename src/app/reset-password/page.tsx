"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import AuthPageFrame from "../auth/auth-page-frame";
import PasswordInput from "../auth/password-input";
import { normalizeMatriculationNumber } from "@/lib/student-profile";

type RecoveryMode = "verify" | "update";

export default function ResetPasswordPage() {
  const [mode, setMode] = useState<RecoveryMode>("verify");
  const [username, setUsername] = useState("");
  const [matriculationNumber, setMatriculationNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function verifyAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim().toLowerCase(),
          matriculationNumber: normalizeMatriculationNumber(matriculationNumber),
          verifyOnly: true,
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Those account details could not be verified.");
      setMode("update");
    } catch (verificationError) {
      setError(verificationError instanceof Error ? verificationError.message : "Could not verify the account.");
    } finally {
      setBusy(false);
    }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim().toLowerCase(),
          matriculationNumber: normalizeMatriculationNumber(matriculationNumber),
          newPassword: password,
          confirmPassword,
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not update your password.");
      window.location.assign("/dashboard");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update your password.");
      setBusy(false);
    }
  }

  return <AuthPageFrame
    kicker="ACCOUNT RECOVERY"
    title={mode === "verify" ? "Reset your password." : "Choose a new password."}
    subtitle={mode === "verify"
      ? "Confirm your username and matriculation number to reset your existing account password."
      : "Choose a password with at least 8 characters."}
  >
    {mode === "verify" ? (
      <form className="auth-form" onSubmit={(event) => void verifyAccount(event)}>
        <label>Username<input autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} /></label>
        <label>Matriculation number<input required value={matriculationNumber} onChange={(event) => setMatriculationNumber(event.target.value)} placeholder="e.g. NOU123456789" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button full-button" type="submit" disabled={busy}>{busy ? "Verifying…" : "Continue"}</button>
      </form>
    ) : (
      <form className="auth-form" onSubmit={(event) => void updatePassword(event)}>
        <label>New password<PasswordInput autoComplete="new-password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <label>Confirm new password<PasswordInput autoComplete="new-password" required minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button full-button" type="submit" disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
      </form>
    )}
    <div className="auth-switch"><p><Link href="/login">← Back to log in</Link></p></div>
  </AuthPageFrame>;
}
