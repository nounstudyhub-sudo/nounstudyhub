"use client";

import Link from "next/link";
import { Suspense, useEffect, useState, type FormEvent } from "react";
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

type AvailabilityStatus = "idle" | "checking" | "available" | "taken" | "error";
type AvailabilityState = {
  username: AvailabilityStatus;
  matricNumber: AvailabilityStatus;
  email: AvailabilityStatus;
};
type AvailabilityResult = {
  available?: boolean;
  canLinkExisting?: boolean;
  claimRequired?: boolean;
  usernameTaken?: boolean;
  matriculationNumberTaken?: boolean;
  emailTaken?: boolean;
  message?: string;
  error?: string;
};

async function checkAvailability(params: URLSearchParams): Promise<AvailabilityResult> {
  const response = await fetch(`/api/auth/availability?${params.toString()}`);
  const result = await response.json().catch(() => ({})) as AvailabilityResult;
  if (!response.ok) throw new Error(result.error || "Could not verify account details.");
  return result;
}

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
  const [canLinkExisting, setCanLinkExisting] = useState(false);
  const [legacyPassword, setLegacyPassword] = useState("");
  const [availability, setAvailability] = useState<AvailabilityState>({
    username: "idle",
    matricNumber: "idle",
    email: "idle",
  });

  function updateField(field: keyof SignupFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
    if (field === "username" || field === "matricNumber") {
      setClaimRequired(false);
      setCanLinkExisting(false);
      setLegacyPassword("");
    }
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
    const params = new URLSearchParams({ username });
    const matriculationNumber = normalizeMatriculationNumber(fields.matricNumber.trim());
    if (matriculationNumber) params.set("matriculationNumber", matriculationNumber);

    let active = true;
    const timer = window.setTimeout(() => {
      void checkAvailability(params)
        .then((result) => {
          if (active) {
            setAvailability((current) => ({
              ...current,
              username: result.usernameTaken ? "taken" : "available",
            }));
          }
        })
        .catch(() => {
          if (active) setAvailability((current) => ({ ...current, username: "error" }));
        });
    }, 450);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [fields.matricNumber, fields.username]);

  useEffect(() => {
    const matriculationNumber = normalizeMatriculationNumber(fields.matricNumber.trim());
    if (!matriculationNumber) return;

    const params = new URLSearchParams({ matriculationNumber });
    const username = fields.username.trim().toLowerCase();
    if (/^[a-z0-9_]{3,40}$/.test(username)) params.set("username", username);

    let active = true;
    const timer = window.setTimeout(() => {
      void checkAvailability(params)
        .then((result) => {
          if (active) {
            setAvailability((current) => ({
              ...current,
              ...(params.has("username")
                ? { username: result.usernameTaken ? "taken" as const : "available" as const }
                : {}),
              matricNumber: result.matriculationNumberTaken ? "taken" : "available",
            }));
            setClaimRequired(result.claimRequired === true);
            setCanLinkExisting(result.canLinkExisting === true);
          }
        })
        .catch(() => {
          if (active) setAvailability((current) => ({ ...current, matricNumber: "error" }));
        });
    }, 450);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [fields.matricNumber, fields.username]);

  useEffect(() => {
    const email = fields.email.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkAvailability(new URLSearchParams({ email }))
        .then((result) => {
          if (active) {
            setAvailability((current) => ({
              ...current,
              email: result.emailTaken ? "taken" : "available",
            }));
          }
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
    setMessage("");
    if (fields.password.length < 8) return setError("Password must be at least 8 characters.");
    if (fields.password !== fields.confirmPassword) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const username = fields.username.trim().toLowerCase();
      const matriculationNumber = normalizeMatriculationNumber(fields.matricNumber.trim());
      const email = fields.email.trim().toLowerCase();
      if (!matriculationNumber) throw new Error("Enter a valid NOUN matriculation number.");
      if (!/^[a-z0-9_]{3,40}$/.test(username)) throw new Error("Use 3–40 letters, numbers, or underscores for your username.");
      if (fields.phone && !/^\d{10}$/.test(fields.phone)) throw new Error("Enter exactly 10 digits after +234-.");
      const phone = fields.phone ? `+234-${fields.phone}` : null;
      const availability = await checkAvailability(new URLSearchParams({
        username,
        matriculationNumber,
        email,
      }));
      setAvailability((current) => ({
        ...current,
        username: availability.usernameTaken ? "taken" : "available",
        matricNumber: availability.matriculationNumberTaken ? "taken" : "available",
        email: availability.emailTaken ? "taken" : "available",
      }));
      setClaimRequired(availability.claimRequired === true);
      setCanLinkExisting(availability.canLinkExisting === true);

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
            email,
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
        if (availability.emailTaken) throw new Error("That email address is already registered.");
        if (availability.usernameTaken) throw new Error("That username is already registered.");
        if (availability.matriculationNumberTaken) throw new Error("That matriculation number is already registered.");
        throw new Error("Those account details are already registered.");
      }
      const canLinkExisting = availability.canLinkExisting === true;

      const supabase = createClient();
      const { data, error: signupError } = await supabase.auth.signUp({
        email,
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

  const availabilityPending = Object.values(availability).some((status) => status === "checking" || status === "error");
  const hasTakenDetails = availability.username === "taken" || availability.matricNumber === "taken";
  const submitDisabled = busy
    || availabilityPending
    || availability.email === "taken"
    || (hasTakenDetails && !claimRequired && !canLinkExisting)
    || (claimRequired && !legacyPassword.trim());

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
      <button className="button full-button" type="submit" disabled={submitDisabled}>{busy ? "Creating account…" : "Create account →"}</button>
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
