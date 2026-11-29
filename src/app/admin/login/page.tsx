'use client';

import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import "../admin.css";
import "./admin-login.css";

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [usernameFocused, setUsernameFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const passwordSelectionRef = useRef<{ start: number; end: number; wasFocused: boolean } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error("The server returned an unexpected response. Please try again.");
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not sign in.");
      router.replace("/admin");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not sign in.");
    } finally {
      setLoading(false);
    }
  }

  function rememberPasswordSelection() {
    const input = passwordInputRef.current;
    if (input) {
      const start = input.selectionStart ?? input.value.length;
      passwordSelectionRef.current = {
        start,
        end: input.selectionEnd ?? start,
        wasFocused: input === document.activeElement,
      };
    }
  }

  function togglePasswordVisibility() {
    if (!passwordSelectionRef.current) rememberPasswordSelection();
    const selection = passwordSelectionRef.current;
    setPasswordVisible((visible) => !visible);
    requestAnimationFrame(() => {
      const input = passwordInputRef.current;
      if (!selection || !input) return;
      if (selection.wasFocused) input.focus();
      input.setSelectionRange(selection.start, selection.end);
      passwordSelectionRef.current = null;
    });
  }

  return <main className="admin-login-page">
    <div className="admin-login-card">
      <Link href="/" className="admin-back">← Back to student site</Link>
      <div className="admin-login-logo">
        <span className="brand-mark">N</span>
        <div><strong>NounStudyHub</strong><small>Admin console</small></div>
      </div>
      <div className="admin-kicker">SECURE ACCESS</div>
      <h1>Welcome back, admin.</h1>
      <p>Manage courses, question banks, and your study community.</p>
      <form onSubmit={submit} autoComplete="off">
        <label>Admin username
          <input
            name="admin-console-username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            onFocus={() => setUsernameFocused(true)}
            readOnly={!usernameFocused}
            required
            autoComplete="username"
            placeholder="Enter admin username"
          />
        </label>
        <label>Password
          <div className="admin-login-password-field">
            <input
              ref={passwordInputRef}
              name="admin-console-password"
              type={passwordVisible ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onFocus={() => setPasswordFocused(true)}
              readOnly={!passwordFocused}
              required
              autoComplete="current-password"
              placeholder="Enter password"
            />
            <button
              className="admin-login-password-toggle"
              type="button"
              aria-label={passwordVisible ? "Hide password" : "Show password"}
              aria-pressed={passwordVisible}
              onMouseDown={(event) => {
                rememberPasswordSelection();
                event.preventDefault();
              }}
              onClick={togglePasswordVisibility}
            >
              {passwordVisible
                ? <EyeOff size={20} aria-hidden="true" />
                : <Eye size={20} aria-hidden="true" />}
            </button>
          </div>
        </label>
        {error && <div className="admin-error" role="alert">{error}</div>}
        <button disabled={loading} type="submit">{loading ? "Signing in…" : "Sign in to dashboard"} <span>→</span></button>
      </form>
      <small className="admin-secure-note">Authentication is handled securely by the server.</small>
    </div>
  </main>;
}
