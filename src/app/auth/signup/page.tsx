"use client";

import Link from "next/link";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import AuthPageFrame from "../auth-page-frame";
import PasswordInput from "../password-input";
import { normalizeMatriculationNumber, normalizeNigerianPhoneDigits } from "@/lib/student-profile";
import { getSafeStudentRedirect } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/client";

type SignupFields = {
  username: string;
  matricNumber: string;
  phone: string;
  email: string;
  password: string;
  confirmPassword: string;
};

type AvailabilityStatus = "idle" | "checking" | "available" | "taken" | "error";
type AvailabilityState = {
  username: AvailabilityStatus;
  matricNumber: AvailabilityStatus;
  email: AvailabilityStatus;
};
type AvailabilityResult = {
  available?: boolean;
  usernameTaken?: boolean;
  matriculationNumberTaken?: boolean;
  emailTaken?: boolean;
  error?: string;
};

async function checkAvailability(params: URLSearchParams): Promise<AvailabilityResult> {
  const response = await fetch(`/api/auth/availability?${params.toString()}`, { cache: "no-store" });
  const result = await response.json().catch(() => ({})) as AvailabilityResult;
  if (!response.ok) throw new Error(result.error || "Could not verify account details.");
  return result;
}

function SignupForm() {
  const searchParams = useSearchParams();
  const next = getSafeStudentRedirect(searchParams.get("next"));
  const [fields, setFields] = useState<SignupFields>({
    username: "",
    matricNumber: "",
    phone: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [availability, setAvailability] = useState<AvailabilityState>({
    username: "idle",
    matricNumber: "idle",
    email: "idle",
  });

  function updateField(field: keyof SignupFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
    if (field === "username") {
      const username = value.trim().toLowerCase();
      setAvailability((current) => ({
        ...current,
        username: /^[a-z0-9_]{3,40}$/.test(username) ? "checking" : "idle",
      }));
    } else if (field === "matricNumber") {
      setAvailability((current) => ({
        ...current,
        matricNumber: normalizeMatriculationNumber(value.trim()) ? "checking" : "idle",
      }));
    } else if (field === "email") {
      const email = value.trim().toLowerCase();
      setAvailability((current) => ({
        ...current,
        email: email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "checking" : "idle",
      }));
    }
  }

  useEffect(() => {
    const username = fields.username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,40}$/.test(username)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkAvailability(new URLSearchParams({ username }))
        .then((result) => {
          if (active) setAvailability((current) => ({
            ...current,
            username: result.usernameTaken ? "taken" : "available",
          }));
        })
        .catch(() => {
          if (active) setAvailability((current) => ({ ...current, username: "error" }));
        });
    }, 450);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [fields.username]);

  useEffect(() => {
    const matriculationNumber = normalizeMatriculationNumber(fields.matricNumber.trim());
    if (!matriculationNumber) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkAvailability(new URLSearchParams({ matriculationNumber }))
        .then((result) => {
          if (active) setAvailability((current) => ({
            ...current,
            matricNumber: result.matriculationNumberTaken ? "taken" : "available",
          }));
        })
        .catch(() => {
          if (active) setAvailability((current) => ({ ...current, matricNumber: "error" }));
        });
    }, 450);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [fields.matricNumber]);

  useEffect(() => {
    const email = fields.email.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkAvailability(new URLSearchParams({ email }))
        .then((result) => {
          if (active) setAvailability((current) => ({
            ...current,
            email: result.emailTaken ? "taken" : "available",
          }));
        })
        .catch(() => {
          if (active) setAvailability((current) => ({ ...current, email: "error" }));
        });
    }, 450);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [fields.email]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (fields.password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (fields.password !== fields.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const username = fields.username.trim().toLowerCase();
      const matriculationNumber = normalizeMatriculationNumber(fields.matricNumber.trim());
      const email = fields.email.trim().toLowerCase();
      if (!matriculationNumber) throw new Error("Enter a valid NOUN matriculation number.");
      if (!/^[a-z0-9_]{3,40}$/.test(username)) throw new Error("Use 3–40 letters, numbers, or underscores for your username.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
      if (fields.phone && !/^\d{10}$/.test(fields.phone)) throw new Error("Enter exactly 10 digits after +234-.");

      const available = await checkAvailability(new URLSearchParams({ username, matriculationNumber, email }));
      setAvailability({
        username: available.usernameTaken ? "taken" : "available",
        matricNumber: available.matriculationNumberTaken ? "taken" : "available",
        email: available.emailTaken ? "taken" : "available",
      });
      if (available.usernameTaken) throw new Error("That username is already registered.");
      if (available.matriculationNumberTaken) throw new Error("That matriculation number is already registered. Sign in to your existing account or use Forgot password.");
      if (available.emailTaken) throw new Error("That email address is already registered.");

      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          matriculationNumber,
          phoneNumber: fields.phone ? `+234-${fields.phone}` : "",
          email,
          password: fields.password,
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not create your account.");
      window.location.assign(next ?? "/dashboard");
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
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      if (next) callbackUrl.searchParams.set("next", next);
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callbackUrl.toString() },
      });
      if (oauthError) throw oauthError;
    } catch (oauthError) {
      setError(oauthError instanceof Error ? oauthError.message : "Could not start Google sign-up.");
      setBusy(false);
    }
  }

  const callbackError = searchParams.get("error") === "google"
    ? "Google sign-in could not be completed. Please try again."
    : searchParams.get("error") === "email-in-use"
      ? "That verified email is already linked to another account. Sign in with that account instead."
      : "";
  const availabilityPending = Object.values(availability).some((status) => status === "checking" || status === "error");
  const submitDisabled = busy
    || availabilityPending
    || availability.username === "taken"
    || availability.matricNumber === "taken"
    || availability.email === "taken";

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
      <label>Username
        <input autoComplete="username" required minLength={3} maxLength={40} value={fields.username} onChange={(event) => updateField("username", event.target.value)} placeholder="username" />
        {availability.username === "checking" && <span className="signup-field-feedback" role="status">Checking username...</span>}
        {availability.username === "available" && <span className="signup-field-feedback available" role="status">Available</span>}
        {availability.username === "taken" && <span className="signup-field-feedback taken" role="status">Not available</span>}
        {availability.username === "error" && <span className="signup-field-feedback taken" role="alert">Could not verify account details.</span>}
      </label>
      <label>Matriculation number
        <input required value={fields.matricNumber} onChange={(event) => updateField("matricNumber", event.target.value)} placeholder="e.g. NOU123456789" />
        {availability.matricNumber === "taken" && <span className="signup-field-feedback taken" role="status">Already used, <Link href="/forgot-password">Forgot password?</Link></span>}
        {availability.matricNumber === "error" && <span className="signup-field-feedback taken" role="alert">Could not verify account details.</span>}
      </label>
      <label>Phone number (optional)<div className="phone-number-input"><span className="phone-number-prefix" aria-hidden="true">+234-</span><input type="tel" autoComplete="tel-national" inputMode="numeric" maxLength={10} pattern="[0-9]{10}" aria-label="Phone number (10 digits)" placeholder="8012345678" value={fields.phone} onChange={(event) => updateField("phone", normalizeNigerianPhoneDigits(event.target.value))} onPaste={(event) => { event.preventDefault(); updateField("phone", normalizeNigerianPhoneDigits(event.clipboardData.getData("text"))); }} /></div></label>
      <label>Email address
        <input autoComplete="email" type="email" required value={fields.email} onChange={(event) => updateField("email", event.target.value)} placeholder="example@gmail.com" />
        {availability.email === "taken" && <span className="signup-field-feedback taken" role="status">Already used, <Link href="/forgot-password">Forgot password?</Link></span>}
        {availability.email === "error" && <span className="signup-field-feedback taken" role="alert">Could not verify account details.</span>}
      </label>
      <label>Password<PasswordInput autoComplete="new-password" required minLength={8} value={fields.password} onChange={(event) => setFields((current) => ({ ...current, password: event.target.value }))} placeholder="At least 8 characters" /></label>
      <label>Confirm password<PasswordInput autoComplete="new-password" required value={fields.confirmPassword} onChange={(event) => setFields((current) => ({ ...current, confirmPassword: event.target.value }))} placeholder="Re-enter your password" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!error && callbackError && <p className="form-error" role="alert">{callbackError}</p>}
      <button className="button full-button" type="submit" disabled={submitDisabled}>{busy ? "Creating account…" : "Create account →"}</button>
    </form>
    <div className="auth-switch signup-auth-switch">
      <p>Already have an account? <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}>Log in</Link></p>
    </div>
  </AuthPageFrame>;
}

export default function SignupPage() {
  return <Suspense fallback={<main className="auth-page" role="status">Loading sign-up…</main>}>
    <SignupForm />
  </Suspense>;
}
