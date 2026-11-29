"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { normalizeMatriculationNumber, normalizeNigerianPhoneDigits } from "@/lib/student-profile";
import styles from "./onboarding.module.css";

export default function OnboardingPage() {
  const [username, setUsername] = useState("");
  const [matricNumber, setMatricNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [claimRequired, setClaimRequired] = useState(false);
  const [legacyPassword, setLegacyPassword] = useState("");

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      try {
        const supabase = createClient();
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user) {
          window.location.replace("/login");
          return;
        }
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("username, matric_number, phone")
          .eq("id", authData.user.id)
          .maybeSingle();
        if (profileError) throw profileError;
        if (!active) return;
        setUsername(profile?.username ?? "");
        setMatricNumber(profile?.matric_number ?? "");
        setPhone(profile?.phone ?? "");
      } catch {
        if (active) setError("Could not load your student profile. Please try again.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProfile();
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const normalizedUsername = username.trim().toLowerCase();
      const normalizedMatric = normalizeMatriculationNumber(matricNumber.trim());
      if (!normalizedMatric) throw new Error("Enter a valid NOUN matriculation number.");
      if (!/^[a-z0-9_]{3,40}$/.test(normalizedUsername)) throw new Error("Use 3–40 letters, numbers, or underscores for your username.");
      const phoneDigits = normalizeNigerianPhoneDigits(phone);
      if (phone && phoneDigits.length !== 10) throw new Error("Enter exactly 10 digits after +234-.");
      const response = await fetch(claimRequired ? "/api/auth/claim-legacy" : "/api/auth/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: normalizedUsername,
          matriculationNumber: normalizedMatric,
          phoneNumber: phone ? `+234-${phoneDigits}` : "",
          ...(claimRequired ? { legacyPassword } : {}),
        }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; redirectTo?: string; claimRequired?: boolean };
      if (!response.ok && result.claimRequired) {
        setClaimRequired(true);
        setError(result.error || "This account belongs to an existing NounStudyHub student. Enter your old password to link your study history.");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Could not finish setting up your account.");
      setClaimRequired(false);
      window.location.assign(result.redirectTo || "/dashboard");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not save your profile.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="onboarding-title">
        {loading ? (
          <div className={styles.loading} role="status">Loading your profile…</div>
        ) : (
          <>
            <div className={styles.googleBadge}>
              <span className={styles.googleMark} aria-hidden="true">G</span>
              Signed in with Google
            </div>
            <h1 id="onboarding-title">Complete Your Student Profile</h1>
            <p className={styles.subtitle}>One last step before you start studying.</p>
            <form className={styles.form} onSubmit={(event) => void submit(event)}>
              <label>
                Username
                <input
                  autoComplete="username"
                  required
                  minLength={3}
                  maxLength={40}
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    setClaimRequired(false);
                    setLegacyPassword("");
                  }}
                  placeholder="Choose a unique username"
                />
              </label>
              <label>
                Matriculation Number
                <input
                  required
                  value={matricNumber}
                  onChange={(event) => {
                    setMatricNumber(event.target.value.toUpperCase());
                    setClaimRequired(false);
                    setLegacyPassword("");
                  }}
                  placeholder="One account per matric number"
                />
              </label>
              <label>
                Phone Number (optional)
                <input
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  maxLength={15}
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="+234..."
                />
              </label>
              {claimRequired && (
                <div className={styles.claimPrompt}>
                  <p>This username/matric number belongs to an existing NounStudyHub account. Enter your old password to link your study history.</p>
                  <label>
                    Old password
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      value={legacyPassword}
                      onChange={(event) => setLegacyPassword(event.target.value)}
                      placeholder="Enter your old password"
                    />
                  </label>
                </div>
              )}
              {error && <p className={styles.error} role="alert">{error}</p>}
              <button className={styles.submit} type="submit" disabled={busy}>
                {busy ? "Saving profile…" : "Complete setup →"}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
