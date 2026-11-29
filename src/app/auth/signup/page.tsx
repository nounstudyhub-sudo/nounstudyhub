"use client";

import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import AuthPageFrame from "../auth-page-frame";
import PasswordInput from "../password-input";
import { createClient } from "@/lib/supabase/client";
import { normalizeMatriculationNumber, normalizeNigerianPhoneDigits } from "@/lib/student-profile";

type SignupFields = {
  username: string;
  matricNumber: string;
  phone: string;
  email: string;
  password: string;
  confirmPassword: string;
};

async function syncAccount() {
  const response = await fetch("/api/auth/sync", { method: "POST" });
  const data = await response.json().catch(() => ({})) as { profileComplete?: boolean; error?: string };
  if (response.status === 409) {
    const supabase = createClient();
    const { error: signoutError } = await supabase.auth.signOut();
    if (signoutError) throw new Error("The account could not be linked, and its temporary sign-in could not be cleared. Please contact support.");
  }
  if (!response.ok) throw new Error(data.error || "Could not finish setting up your account.");
  window.location.assign(data.profileComplete ? "/" : "/onboarding");
}

function SupabaseSignupForm() {
  const searchParams = useSearchParams();
  const [fields, setFields] = useState<SignupFields>({
    username: "",
    matricNumber: "",
    phone: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [claimRequired, setClaimRequired] = useState(false);
  const [legacyPassword, setLegacyPassword] = useState("");

  function updateField(field: keyof SignupFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
    if (field === "username" || field === "matricNumber") {
      setClaimRequired(false);
      setLegacyPassword("");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (fields.password.length < 8) return setError("Password must be at least 8 characters.");
    if (fields.password !== fields.confirmPassword) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const username = fields.username.trim().toLowerCase();
      const matriculationNumber = normalizeMatriculationNumber(fields.matricNumber.trim());
      if (!matriculationNumber) throw new Error("Enter a valid NOUN matriculation number.");
      if (!/^[a-z0-9_]{3,40}$/.test(username)) throw new Error("Use 3–40 letters, numbers, or underscores for your username.");
      if (fields.phone && !/^\d{10}$/.test(fields.phone)) throw new Error("Enter exactly 10 digits after +234-.");
      const phone = fields.phone ? `+234-${fields.phone}` : null;
      const availabilityResponse = await fetch(
        `/api/auth/availability?username=${encodeURIComponent(username)}&matriculationNumber=${encodeURIComponent(matriculationNumber)}`,
      );
      const availability = await availabilityResponse.json().catch(() => ({})) as {
        available?: boolean;
        canLinkExisting?: boolean;
        claimRequired?: boolean;
        message?: string;
        error?: string;
      };
      if (!availabilityResponse.ok) throw new Error(availability.error || "Could not verify account details.");
      if (availability.claimRequired) {
        setClaimRequired(true);
        if (!legacyPassword) {
          setMessage(availability.message || "This username/matric number belongs to an existing NounStudyHub account. Enter your old password to link your study history.");
          return;
        }

        const claimResponse = await fetch("/api/auth/claim-legacy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username,
            matriculationNumber,
            phoneNumber: phone || "",
            legacyPassword,
            email: fields.email.trim(),
            password: fields.password,
          }),
        });
        const claimData = await claimResponse.json().catch(() => ({})) as { error?: string; email?: string };
        if (!claimResponse.ok || !claimData.email) {
          throw new Error(claimData.error || "Could not link the existing study account.");
        }

        const supabase = createClient();
        const { error: signinError } = await supabase.auth.signInWithPassword({
          email: claimData.email,
          password: fields.password,
        });
        if (signinError) {
          throw new Error("Your account was upgraded, but sign-in could not be completed. Please log in with your new email and password.");
        }
        const syncResponse = await fetch("/api/auth/sync", { method: "POST" });
        const syncData = await syncResponse.json().catch(() => ({})) as { error?: string };
        if (!syncResponse.ok) throw new Error(syncData.error || "Could not finish signing in.");
        window.location.assign("/dashboard");
        return;
      }
      if (!availability.available) {
        setClaimRequired(false);
        throw new Error("That username or matriculation number is already registered.");
      }
      const canLinkExisting = availability.canLinkExisting === true;

      const supabase = createClient();
      const { data, error: signupError } = await supabase.auth.signUp({
        email: fields.email.trim(),
        password: fields.password,
        options: {
          data: {
            username,
            matric_number: matriculationNumber,
            phone,
          },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (signupError) throw signupError;
      if (data.session) {
        await syncAccount();
        return;
      }
      setMessage(canLinkExisting
        ? "Check your inbox, then open the confirmation link in this browser to link your existing MongoDB account."
        : "Check your inbox to confirm your email, then use the sign-in link below.");
    } catch (signupError) {
      setError(signupError instanceof Error ? signupError.message : "Could not create your account.");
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
      setError(oauthError instanceof Error ? oauthError.message : "Could not start Google sign-up.");
      setBusy(false);
    }
  }

  return <AuthPageFrame
    kicker="CREATE AN ACCOUNT"
    title="Start studying with purpose."
    subtitle="Create your free account with Google or email to start practicing."
  >
    <button className="button button-secondary full-button" type="button" onClick={() => void continueWithGoogle()} disabled={busy}>
      Continue with Google
    </button>
    <div className="auth-divider"><span />or sign up with email<span /></div>
    <form className="auth-form" onSubmit={(event) => void submit(event)}>
      <label>Username<input autoComplete="username" required minLength={3} maxLength={40} value={fields.username} onChange={(event) => updateField("username", event.target.value)} placeholder="username" /></label>
      <label>Matriculation number<input required value={fields.matricNumber} onChange={(event) => updateField("matricNumber", event.target.value)} placeholder="e.g. NOU123456789" /></label>
      <label>Phone number (optional)<div className="phone-number-input"><span className="phone-number-prefix" aria-hidden="true">+234-</span><input type="tel" autoComplete="tel-national" inputMode="numeric" maxLength={10} pattern="[0-9]{10}" aria-label="Phone number (10 digits)" placeholder="8012345678" value={fields.phone} onChange={(event) => updateField("phone", normalizeNigerianPhoneDigits(event.target.value))} onPaste={(event) => { event.preventDefault(); updateField("phone", normalizeNigerianPhoneDigits(event.clipboardData.getData("text"))); }} /></div></label>
      <label>Email address<input autoComplete="email" type="email" required value={fields.email} onChange={(event) => updateField("email", event.target.value)} placeholder="example@gmail.com" /></label>
      <label>Password<PasswordInput autoComplete="new-password" required minLength={8} value={fields.password} onChange={(event) => updateField("password", event.target.value)} placeholder="At least 8 characters" /></label>
      <label>Confirm password<PasswordInput autoComplete="new-password" required value={fields.confirmPassword} onChange={(event) => updateField("confirmPassword", event.target.value)} placeholder="Re-enter your password" /></label>
      {claimRequired && (
        <div className="legacy-claim-prompt">
          <p>This username/matric number belongs to an existing NounStudyHub account. Enter your old password to link your study history.</p>
          <label>Old password<PasswordInput autoComplete="current-password" required value={legacyPassword} onChange={(event) => setLegacyPassword(event.target.value)} placeholder="Enter your old password" /></label>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!error && searchParams.get("error") === "account-conflict" && <p className="form-error" role="alert">Those details belong to an existing account. Use the same username and matriculation number to be prompted for its old password, or sign in at <Link href="/legacy-login">legacy login</Link>.</p>}
      {message && <p className="form-success" role="status">{message}</p>}
      <button className="button full-button" type="submit" disabled={busy}>{busy ? "Creating account…" : "Create account →"}</button>
    </form>
    <div className="auth-switch signup-auth-switch">
      <p>Already have an account? <Link href="/login">Log in</Link></p>
    </div>
  </AuthPageFrame>;
}

export default function SupabaseSignupPage() {
  return <Suspense fallback={<main className="auth-page" role="status">Loading sign-up…</main>}>
    <SupabaseSignupForm />
  </Suspense>;
}
