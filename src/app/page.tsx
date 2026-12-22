'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import ReviewView from "./review-view";
import { AiPracticePanel, AiStudyAssistant, MockQuestionReview, PerformanceDashboard, type AiCourse } from "./ai-components";
import { ExitIcon, NotificationCenter, StudentCourseContent, StudentDashboard, StudentHistory, StudentProfile, StudentRequests, type NotificationItem } from "./student-data-views";
import { StudentStudyMaterialsPanel, type CourseStudyMaterials } from "./study-material-actions";
import GpaCalculator from "./gpa-calculator/gpa-calculator";
import DashboardCourseSearch, { normalizeCourseSearchText } from "./dashboard-course-search";
import LeaderboardRankPopup from "./leaderboard-rank-popup";
import MockSession from "./mock-session";
import MockSetup from "./mock-setup";
import CourseSearchEmptyState from "./course-search-empty-state";
import { getSafeStudentRedirect } from "@/lib/auth/redirect";
import { getStudentViewFromLocation, getStudentViewHref } from "@/lib/student-view-routing";
import type { StudentCourseOverview } from "@/lib/student-course-overview-types";
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Bot,
  Calculator,
  ChartNoAxesCombined,
  ClipboardList,
  CalendarDays,
  FilePlus2,
  Compass,
  Heart,
  Eye,
  EyeOff,
  LayoutDashboard,
  MessageSquarePlus,
  Search,
  SlidersHorizontal,
  ChevronDown,
  ListChecks,
  Play,
  RotateCcw,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import type { LeaderboardPeriod } from "@/lib/leaderboard-period";
import { getLeaderboardPeriodFromUrl, getServerLeaderboardPeriod, subscribeToLeaderboardPeriod, updateLeaderboardPeriodUrl } from "@/lib/leaderboard-period-client";
import SiteFooter from "./site-footer";
import landingHeroStyles from "./landing-hero.module.css";
import savedStyles from "./saved-courses.module.css";
import courseLibraryStyles from "./course-library.module.css";

type User = { id: string; username: string; matriculationNumber: string; phoneNumber: string | null; email?: string | null; emailVerified?: boolean; role: string; isActive: boolean; createdAt: string };
type Course = CourseStudyMaterials & { id: string; code: string; title: string; description: string; questionCount: number; moduleCount?: number; favorite?: boolean; savedAt?: string; createdAt?: string; viewedModuleIds?: string[]; viewedUnitIds?: string[]; mcqAvailable?: number; fbqAvailable?: number; mixedAvailable?: number };
type Attempt = { attempt: { id: string; type?: "PAST_QUESTION" | "AI_PRACTICE"; courseId?: string; totalQuestions: number; correctAnswers: number; unanswered?: number; percentage: number; startedAt: string; timeUsed: number }; course: Course };
type MockQuestion = { id: string; position: number; questionType: "MCQ" | "FBQ" | "TF"; question: string; year?: string | number | null; options?: Partial<Record<"A" | "B" | "C" | "D", string | null>> };
type LeaderboardRow = { id: string; rank: number; username: string; shared: number; average: number; attempts: number };
type LeaderboardData = { period: LeaderboardPeriod; range: { start: string; end: string; label: string }; rows: LeaderboardRow[]; forming: boolean; groupSize: number; bestShared: number; me: { username: string; average: number; attempts: number; rank: number | null; rankChange: number | null; courses: number; shared: number } };
type LeaderboardEventItem = { id: string; eventId: string; type: "assigned" | "climbed" | "dropped" | "new_first"; title: string; message: string; rank: number; change: number | null; createdAt: string };
type LeaderboardProgress = { events: LeaderboardEventItem[] };
type AppView = "landing" | "login" | "signup" | "dashboard" | "courses" | "saved" | "course" | "setup" | "mock" | "result" | "review" | "history" | "requests" | "leaderboard" | "study-materials" | "gpa-calculator" | "profile" | "contact" | "ai-chat" | "performance" | "ai-practice";

const sampleCourses: Course[] = [
  { id: "sample-eco231", code: "ECO231", title: "Micro Economic Theory I", description: "Build a practical understanding of choice, markets, and the forces that shape economic decisions.", questionCount: 540 },
  { id: "sample-acc203", code: "ACC203", title: "Financial Accounting II", description: "Explore financial reporting, company accounts, and the language of business with clarity.", questionCount: 420 },
  { id: "sample-bus207", code: "BUS207", title: "Business Communication", description: "Sharpen the communication skills that help ideas travel further in modern organisations.", questionCount: 318 },
  { id: "sample-bfn209", code: "BFN209", title: "Introduction to Banking", description: "Understand banking systems, institutions, instruments, and the Nigerian financial landscape.", questionCount: 286 },
  { id: "sample-gst201", code: "GST201", title: "Nigerian Peoples and Culture", description: "A thoughtful study of the rich histories, cultures, and communities that make Nigeria.", questionCount: 375 },
  { id: "sample-mth101", code: "MTH101", title: "Elementary Mathematics", description: "Strengthen the fundamentals you need to solve quantitative problems with confidence.", questionCount: 260 },
];

const sampleAttempts: Attempt[] = [
  { attempt: { id: "a1", totalQuestions: 50, correctAnswers: 42, percentage: 84, startedAt: "2026-09-09T10:00:00", timeUsed: 2200 }, course: sampleCourses[0] },
  { attempt: { id: "a2", totalQuestions: 30, correctAnswers: 24, percentage: 80, startedAt: "2026-09-07T14:20:00", timeUsed: 1400 }, course: sampleCourses[1] },
  { attempt: { id: "a3", totalQuestions: 40, correctAnswers: 31, percentage: 78, startedAt: "2026-09-04T08:40:00", timeUsed: 1960 }, course: sampleCourses[2] },
];

const iconMap: Record<string, string> = { grid: "▦", book: "▤", clock: "◷", heart: "♡", chart: "↗", user: "◯", request: "＋", phone: "◌", bell: "♧", logout: "↗", search: "⌕", arrow: "→", check: "✓", spark: "✦", menu: "☰", chevron: "⌄", lock: "▣", close: "×", play: "▶", filter: "≡" };
function Icon({ name, className = "" }: { name: string; className?: string }) { return <span aria-hidden="true" className={`icon ${className}`}>{iconMap[name] ?? "•"}</span>; }

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) } });
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json().catch(() => ({})) : {};
  if (!response.ok) {
    const payload = data as { error?: string; message?: string };
    throw new Error(payload.error || payload.message || "Something went wrong.");
  }
  return data as T;
}

function Logo({ dark = false }: { dark?: boolean }) {
  return <div className={`brand ${dark ? "brand-dark" : ""}`}><span className="brand-mark">N</span><span>NounStudyHub</span></div>;
}

function Button({ children, variant = "primary", onClick, type = "button", className = "", disabled = false }: { children: React.ReactNode; variant?: "primary" | "secondary" | "ghost" | "light"; onClick?: () => void; type?: "button" | "submit"; className?: string; disabled?: boolean }) {
  return <button disabled={disabled} type={type} onClick={onClick} className={`button button-${variant} ${className}`}>{children}</button>;
}

function SearchField({ value, onChange, placeholder = "Search Courses", onFocus, id }: { value: string; onChange: (value: string) => void; placeholder?: string; onFocus?: () => void; id?: string }) {
  return <label className="search-field"><Icon name="search"/><input id={id} value={value} onChange={(e) => onChange(e.target.value)} onFocus={onFocus} placeholder={placeholder} aria-label={placeholder}/><span className="search-shortcut-badge">Search</span></label>;
}

function Landing() {
  return <div className="landing-page">
    <nav className={`public-nav container ${landingHeroStyles.landingNav}`} aria-label="Main navigation">
      <Logo/>
      <div className={landingHeroStyles.landingNavLinks}>
        <Link href="/why-nounstudyhub">Why NounStudyHub</Link>
        <Link href="/copyright">Copyright</Link>
        <Link href="/contact">Contact us</Link>
      </div>
      <div className="nav-actions">
        <Link className="button button-ghost" href="/login">Login</Link>
        <Link className="button" href="/signup">Create Account <Icon name="arrow"/></Link>
      </div>
    </nav>
    <main>
      <section className={`hero container ${landingHeroStyles.heroSplit}`}>
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot"/> AI-POWERED EXAM PREP FOR NOUN STUDENTS</div>
          <h1>Study with purpose.<br/><em>Pass with confidence.</em></h1>
          <p>One focused space for NOUN students to read clear summaries, practise past-question mocks, and get instant explanations from your course-aware AI Tutor.</p>
          <div className="hero-actions"><Link className="button" href="/signup">Start learning free <Icon name="arrow"/></Link><Link className="button button-light" href="/courses"><Icon name="play"/> Explore courses</Link></div>
          <div className={landingHeroStyles.heroProof}>
            <div className="avatar-stack" aria-hidden="true"><span>AD</span><span>MK</span><span>SA</span><span>+</span></div>
            <div><strong>Trusted by focused students</strong><small>Join a growing study community</small></div>
          </div>
        </div>
        <div className={`hero-visual ${landingHeroStyles.heroVisual}`}>
          <div className="hero-glow" aria-hidden="true"/>
          <div className={`preview-window ${landingHeroStyles.dashboardPreview}`}>
            <div className={`preview-top ${landingHeroStyles.previewBar}`}>
              <span className={`preview-dots ${landingHeroStyles.previewDots}`} aria-hidden="true">● ● ●</span>
              <span>nounstudyhub.online</span>
              <span className="preview-notice"><span className="icon">⌑</span></span>
            </div>
            <div className={landingHeroStyles.dashboardLayout}>
              <aside className={landingHeroStyles.dashboardSidebar} aria-label="Dashboard preview navigation">
                <Link href="/" className={landingHeroStyles.dashboardBrand}><span className="brand-mark">N</span><span>NounStudyHub</span></Link>
                <span className={landingHeroStyles.dashboardLabel}>STUDY SPACE</span>
                <nav className={landingHeroStyles.dashboardSidebarNav}>
                  <Link className={landingHeroStyles.selected} href="/dashboard"><LayoutDashboard/><span>Overview</span></Link>
                  <Link href="/courses"><BookOpen/><span>All courses</span></Link>
                  <Link href="/dashboard"><Bookmark/><span>Saved courses</span></Link>
                  <Link href="/dashboard"><Bot/><span>Study assistant</span></Link>
                  <Link href="/dashboard"><ChartNoAxesCombined/><span>Performance</span></Link>
                  <Link href="/dashboard"><MessageSquarePlus/><span>AI practice</span></Link>
                  <Link href="/dashboard"><ClipboardList/><span>Mock history</span></Link>
                  <Link href="/dashboard/leaderboard"><Trophy/><span>Leaderboard</span></Link>
                </nav>
                <span className={`${landingHeroStyles.dashboardLabel} ${landingHeroStyles.yourSpaceLabel}`}>YOUR SPACE</span>
                <nav className={landingHeroStyles.dashboardSidebarNav}>
                  <Link href="/profile"><UserRound/><span>My Profile</span></Link>
                  <Link href="/dashboard"><MessageSquarePlus/><span>Request a Course</span></Link>
                  <Link href="/contact"><UserRound/><span>Contact Us</span></Link>
                </nav>
              </aside>
              <div className={landingHeroStyles.dashboardMain}>
                <div className={landingHeroStyles.dashboardWelcome}>
                  <div><small>MONDAY, LET’S MAKE IT COUNT</small><h2>Welcome back, <span>khalifa</span></h2><p>Your next focused study session is waiting.</p></div>
                  <span className={landingHeroStyles.dashboardAvatar}>K</span>
                </div>
                <div className={landingHeroStyles.dashboardStats}>
                  <div className={landingHeroStyles.statCard}><span className={`${landingHeroStyles.statIcon} ${landingHeroStyles.mint}`}><ClipboardList/></span><small>Mocks completed</small><strong>31</strong></div>
                  <div className={landingHeroStyles.statCard}><span className={`${landingHeroStyles.statIcon} ${landingHeroStyles.blue}`}><ChartNoAxesCombined/></span><small>Average score</small><strong>78<em>%</em></strong></div>
                  <div className={landingHeroStyles.statCard}><span className={`${landingHeroStyles.statIcon} ${landingHeroStyles.sand}`}><Bookmark/></span><small>Saved courses</small><strong>9</strong></div>
                </div>
                <div className={landingHeroStyles.sectionHeading}><strong>Continue studying</strong><Link href="/courses">View courses <ArrowRight/></Link></div>
                <Link href="/courses" className={landingHeroStyles.previewCourse}>
                  <span className={landingHeroStyles.courseCode}>BFN</span>
                  <span className={landingHeroStyles.courseInfo}><strong>BFN209 262</strong><small>Introduction to Finance</small><i><b/></i></span>
                  <span className={landingHeroStyles.courseArrow}><ArrowRight/></span>
                </Link>
                <div className={`${landingHeroStyles.sectionHeading} ${landingHeroStyles.recentHeading}`}><strong>Recently attempted</strong><Link href="/dashboard">View history <ArrowRight/></Link></div>
                <Link href="/dashboard" className={landingHeroStyles.previewAttempt}>
                  <span className={landingHeroStyles.attemptIcon}><ClipboardList/></span>
                  <span><strong>FIN201 · Mock 4</strong><small>Completed just now</small></span>
                  <b>82%</b>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section id="features" className="feature-section container"><div className="section-heading centered"><div className="eyebrow">EVERYTHING IN ONE PLACE</div><h2>A calmer way to prepare.</h2><p>Less time searching. More time understanding what matters.</p></div><div className="feature-grid"><FeatureCard icon="book" title="Read with clarity" text="Course summaries and focused modules turn heavy topics into clear, useful notes." tone="mint" href="/why-nounstudyhub#read-with-clarity"/><FeatureCard icon="chart" title="Practice with purpose" text="Past-question-based mocks help you build the confidence that comes from real practice." tone="blue" href="/why-nounstudyhub#practice-with-purpose"/><FeatureCard icon="spark" title="See your progress" text="Know what is improving, where to focus next, and how you compare with peers." tone="sand" href="/why-nounstudyhub#see-your-progress"/></div></section>
      <section id="how" className="how-section"><div className="container how-grid"><div><div className="eyebrow">YOUR STUDY FLOW</div><h2>Small sessions.<br/><em>Real momentum.</em></h2><p>Find a course, understand the topic, test yourself and come back stronger. NounStudyHub keeps every step connected.</p><Link className="button" href="/signup">Build your study rhythm <Icon name="arrow"/></Link></div><div className="steps"><Step number="01" title="Search Your Courses" text="Search any NOUN course by its code or title." href="/courses"/><Step number="02" title="Learn the essentials" text="Move through clear modules and summaries." href="/signup"/><Step number="03" title="Put it to the test" text="Take a mock built from real past questions." href="/login"/></div></div></section>
      <section id="contact" className="landing-cta container"><div><div className="eyebrow">READY WHEN YOU ARE</div><h2>Your next confident attempt starts here.</h2></div><Link className="button" href="/signup">Create your free account <Icon name="arrow"/></Link></section>
    </main>
    <SiteFooter />
  </div>;
}
function FeatureCard({ icon, title, text, tone, href }: { icon: string; title: string; text: string; tone: string; href: string }) { return <article className="feature-card"><div className={`feature-icon ${tone}`}><Icon name={icon}/></div><h3>{title}</h3><p>{text}</p><Link href={href}>Learn more <Icon name="arrow"/></Link></article>; }
function Step({ number, title, text, href }: { number: string; title: string; text: string; href: string }) { return <Link href={href} className="step group"><span>{number}</span><div><h3>{title}</h3><p>{text}</p></div><Icon name="arrow"/></Link>; }

function LegacyAuthScreen({ mode, setMode, onSuccess, onBackHome }: { mode: "login" | "signup"; setMode: (mode: "login" | "signup") => void; onSuccess: (user: User) => void; onBackHome: () => void }) {
  const [isRecovery, setRecovery] = useState(false); const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [showPassword, setShowPassword] = useState(false); const [showConfirmPassword, setShowConfirmPassword] = useState(false); const [showNewPassword, setShowNewPassword] = useState(false); const [matriculationNumber, setMatriculationNumber] = useState(""); const [newPassword, setNewPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState(""); const [available, setAvailable] = useState<boolean | null>(null); const [error, setError] = useState(""); const [loading, setLoading] = useState(false);
  useEffect(() => { if (mode !== "signup" || username.length < 3) return; const timer = setTimeout(() => requestJson<{ available: boolean }>(`/api/auth/availability?username=${encodeURIComponent(username)}`).then((data) => setAvailable(data.available)).catch(() => setAvailable(null)), 250); return () => clearTimeout(timer); }, [username, mode]);
  async function submit(e: FormEvent) { e.preventDefault(); setError(""); if (mode === "signup" && password !== confirmPassword) { setError("Passwords do not match."); return; } if (isRecovery && newPassword.length < 8) { setError("New password must be at least 8 characters."); return; } if (isRecovery && newPassword !== confirmPassword) { setError("Passwords do not match."); return; } setLoading(true); try { const data = isRecovery ? await requestJson<{ user: User }>("/api/auth/recover", { method: "POST", body: JSON.stringify({ username, matriculationNumber, newPassword, confirmPassword }) }) : await requestJson<{ user: User }>(`/api/auth/${mode === "login" ? "login" : "register"}`, { method: "POST", body: JSON.stringify({ username, password, matriculationNumber }) }); onSuccess(data.user); } catch (e) { setError(e instanceof Error ? e.message : "Unable to continue."); } finally { setLoading(false); } }
  return <div className="auth-page"><div className="auth-visual"><div className="auth-visual-top"><Logo dark/><span>Student learning space</span></div><div className="auth-visual-copy"><div className="eyebrow">FOCUS ON THE NEXT STEP</div><h1>Make every study hour count.</h1><p>Summaries, past questions and progress — organised around the courses you care about.</p></div><div className="auth-quote"><span>“</span><p>NounStudyHub makes revision feel less overwhelming. I finally know what to study next.</p><small>— A focused NOUN student</small></div><div className="auth-visual-footer"><span>01 / 03</span><div><i/><i/><i/></div></div></div><div className="auth-form-side"><button className="back-button" onClick={onBackHome}><Icon name="arrow"/> Back to home</button><div className="auth-form-wrap"><div className="auth-mobile-logo"><Logo/></div>{isRecovery ? <><div className="auth-kicker">ACCOUNT RECOVERY</div><h2>Reset your password.</h2><p className="auth-sub">Use your username and matriculation number to get back in.</p></> : <><div className="auth-kicker">{mode === "login" ? "WELCOME BACK" : "GET STARTED"}</div><h2>{mode === "login" ? "Welcome back." : "Create your account."}</h2><p className="auth-sub">{mode === "login" ? "Your next focused session is waiting." : "Join thousands of students studying with purpose."}</p></>}
    <form onSubmit={submit} className="auth-form"><label>Username<input autoComplete="username" value={username} onChange={(e) => { setUsername(e.target.value); setAvailable(null); }} placeholder="e.g. Khalifa" required/>{mode === "signup" && username.length >= 3 && available !== null && <span className={`availability ${available ? "yes" : "no"}`}>{available ? "✓ Username available" : "× Username already taken"}</span>}</label>{mode === "signup" && <><label>Password<div className="password-input-wrap"><input type={showPassword ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" required/><button className="password-visibility-toggle" type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}</button></div><span className="password-rule">Use at least 8 characters</span></label><label>Confirm password<div className="password-input-wrap"><input type={showConfirmPassword ? "text" : "password"} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Re-enter your password" required/><button className="password-visibility-toggle" type="button" aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((visible) => !visible)}>{showConfirmPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}</button></div>{password && confirmPassword && <span className={`availability ${password === confirmPassword ? "yes" : "no"}`}>{password === confirmPassword ? "✓ Passwords match" : "× Passwords do not match"}</span>}</label><label>Matriculation number<input value={matriculationNumber} onChange={(e) => setMatriculationNumber(e.target.value)} placeholder="e.g. Nou123456789" required/></label></>}{mode === "login" && <label>Password<div className="password-input-wrap"><input type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" required/><button className="password-visibility-toggle" type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}</button></div></label>}{isRecovery && <><label>Matriculation number<input value={matriculationNumber} onChange={(e) => setMatriculationNumber(e.target.value)} placeholder="e.g. Nou123456789" required/></label><label>New password<div className="password-input-wrap"><input type={showNewPassword ? "text" : "password"} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="At least 8 characters" required/><button className="password-visibility-toggle" type="button" aria-label={showNewPassword ? "Hide new password" : "Show new password"} aria-pressed={showNewPassword} onClick={() => setShowNewPassword((visible) => !visible)}>{showNewPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}</button></div><span className="password-rule">Use at least 8 characters</span></label><label>Confirm new password<div className="password-input-wrap"><input type={showConfirmPassword ? "text" : "password"} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Re-enter your new password" required/><button className="password-visibility-toggle" type="button" aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((visible) => !visible)}>{showConfirmPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}</button></div>{newPassword && confirmPassword && <span className={`availability ${newPassword === confirmPassword ? "yes" : "no"}`}>{newPassword === confirmPassword ? "✓ Passwords match" : "× Passwords do not match"}</span>}</label></>}{error && <div className="form-error"><Icon name="close"/> {error}</div>}<Button type="submit" className="full-button" disabled={loading}>{loading ? "Please wait…" : isRecovery ? "Reset password" : mode === "login" ? "Log in to NounStudyHub" : "Create my account"}<Icon name="arrow"/></Button></form>
    <div className="auth-switch">
      {mode === "login" && !isRecovery && <button onClick={() => setRecovery(true)}>Forgot password?</button>}
      {mode === "signup" && <p>Want email or Google sign-up? <Link href="/auth/signup">Use the new sign-up</Link></p>}
      <p>
        {isRecovery ? "Remembered your password?" : mode === "login" ? "New to NounStudyHub?" : "Already have an account?"}{" "}
        {isRecovery ? (
          <button onClick={() => { setRecovery(false); setMode("login"); }}>Log in</button>
        ) : (
          <Link href={mode === "login" ? "/signup" : "/login"}>{mode === "login" ? "Create an account" : "Log in"}</Link>
        )}
      </p>
    </div></div><div className="auth-help">By continuing, you agree to our <Link href="/terms">Terms of use</Link> and <Link href="/privacy">Privacy policy</Link>.</div></div></div>;
}

type AuthScreenProps = { mode: "login" | "signup"; setMode: (mode: "login" | "signup") => void; onSuccess: (user: User) => void; onBackHome: () => void };

function AuthScreen(props: AuthScreenProps) {
  if (props.mode === "signup") return <LegacyAuthScreen {...props}/>;
  return <LoginRecoveryScreen {...props}/>;
}

function LoginRecoveryScreen({ setMode, onSuccess, onBackHome }: AuthScreenProps) {
  const [recoveryStep, setRecoveryStep] = useState<"verify" | "password" | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [matriculationNumber, setMatriculationNumber] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (recoveryStep === "password" && newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (recoveryStep === "password" && newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      if (recoveryStep === "verify") {
        await requestJson<{ verified: boolean }>("/api/auth/recover", {
          method: "POST",
          body: JSON.stringify({ username, matriculationNumber, verifyOnly: true }),
        });
        setRecoveryStep("password");
        return;
      }

      if (recoveryStep === "password") {
        const data = await requestJson<{ user: User }>("/api/auth/recover", {
          method: "POST",
          body: JSON.stringify({ username, matriculationNumber, newPassword, confirmPassword }),
        });
        onSuccess(data.user);
        return;
      }

      const data = await requestJson<{ user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      onSuccess(data.user);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to continue.");
    } finally {
      setLoading(false);
    }
  }

  return <div className="auth-page">
    <div className="auth-visual"><div className="auth-visual-top"><Logo dark/><span>Student learning space</span></div><div className="auth-visual-copy"><div className="eyebrow">FOCUS ON THE NEXT STEP</div><h1>Make every study hour count.</h1><p>Summaries, past questions and progress — organised around the courses you care about.</p></div><div className="auth-quote"><span>“</span><p>NounStudyHub makes revision feel less overwhelming. I finally know what to study next.</p><small>— A focused NOUN student</small></div><div className="auth-visual-footer"><span>01 / 03</span><div><i/><i/><i/></div></div></div>
    <div className="auth-form-side">
      <button className="back-button" onClick={onBackHome}><Icon name="arrow"/> Back to home</button>
      <div className="auth-form-wrap">
        <div className="auth-mobile-logo"><Logo/></div>
        <div className="auth-kicker">{recoveryStep ? "ACCOUNT RECOVERY" : "WELCOME BACK"}</div>
        <h2>{recoveryStep === "verify" ? "Verify your details." : recoveryStep === "password" ? "Choose a new password." : "Welcome back."}</h2>
        <p className="auth-sub">{recoveryStep === "verify" ? "Enter your username and matric number to continue." : recoveryStep === "password" ? `Identity verified for ${username}. Set a new password to finish.` : "Your next focused session is waiting."}</p>
        <form onSubmit={submit} className="auth-form">
          {!recoveryStep && <><label>Username<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="e.g. Khalifa" required/></label><label>Password<div className="password-input-wrap"><input type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" required/><button className="password-visibility-toggle" type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}</button></div></label></>}
          {recoveryStep === "verify" && <><label>Username<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="e.g. Khalifa" required/></label><label>Matric Number (Matriculation number)<input value={matriculationNumber} onChange={(event) => setMatriculationNumber(event.target.value)} placeholder="e.g. Nou123456789" required/></label></>}
          {recoveryStep === "password" && <><label>New Password<div className="password-input-wrap"><input type={showNewPassword ? "text" : "password"} autoComplete="new-password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="At least 8 characters" required/><button className="password-visibility-toggle" type="button" aria-label={showNewPassword ? "Hide new password" : "Show new password"} aria-pressed={showNewPassword} onClick={() => setShowNewPassword((visible) => !visible)}>{showNewPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}</button></div><span className="password-rule">Use at least 8 characters</span></label><label>Confirm Password<div className="password-input-wrap"><input type={showConfirmPassword ? "text" : "password"} autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter your new password" required/><button className="password-visibility-toggle" type="button" aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((visible) => !visible)}>{showConfirmPassword ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}</button></div>{confirmPassword && <span className={`availability ${newPassword === confirmPassword ? "yes" : "no"}`}>{newPassword === confirmPassword ? "✓ Passwords match" : "× Passwords do not match"}</span>}</label></>}
          {error && <div className="form-error"><Icon name="close"/> {error}</div>}
          <Button type="submit" className="full-button" disabled={loading}>{loading ? "Please wait…" : recoveryStep === "verify" ? "Verify details" : recoveryStep === "password" ? "Reset password" : "Log in to NounStudyHub"}<Icon name="arrow"/></Button>
        </form>
        <div className="auth-switch">
          {!recoveryStep && <button onClick={() => { setError(""); setRecoveryStep("verify"); }}>Forgot password?</button>}
          {!recoveryStep && <p>Using an email account? <Link href="/auth/login">Sign in with email or Google</Link></p>}
          {recoveryStep && <p>Email account? <Link href="/reset-password">Reset password by email</Link></p>}
          {recoveryStep === "password" && <button onClick={() => { setError(""); setRecoveryStep("verify"); }}>Change username or matric number</button>}
          <p>
            {recoveryStep ? "Remembered your password?" : "New to NounStudyHub?"}{" "}
            {recoveryStep ? (
              <button onClick={() => setRecoveryStep(null)}>Log in</button>
            ) : (
              <Link href="/signup">Create an account</Link>
            )}
          </p>
        </div>
      </div>
      <div className="auth-help">By continuing, you agree to our <Link href="/terms">Terms of use</Link> and <Link href="/privacy">Privacy policy</Link>.</div>
    </div>
  </div>;
}

function AppShell({ user, view, setView, onLogout, children, onNotificationSelect }: { user: User; view: AppView; setView: (view: AppView) => void; onLogout: () => void; children: React.ReactNode; onNotificationSelect: (notification: NotificationItem) => void | Promise<void> }) {
  const pathname = usePathname();
  const [sidebarState, setSidebarState] = useState({ pathname, open: false });
  const sidebar = sidebarState.pathname === pathname && sidebarState.open;
  const setSidebar = (open: boolean) => setSidebarState({ pathname, open });
  useEffect(() => {
    if (!sidebar) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.dispatchEvent(new Event("student-sidebar-open"));
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [sidebar]);
  useEffect(() => {
    document.body.style.overflow = "";
    document.body.style.position = "";
    return () => {
      document.body.style.overflow = "";
      document.body.style.position = "";
    };
  }, [pathname]);
  const nav = [{ id: "dashboard" as AppView, label: "Overview", icon: "grid" }, { id: "courses" as AppView, label: "All courses", icon: "book" }, { id: "saved" as AppView, label: "Saved courses", icon: "heart" }, { id: "ai-chat" as AppView, label: "Study assistant", icon: "spark" }, { id: "performance" as AppView, label: "Performance", icon: "chart" }, { id: "ai-practice" as AppView, label: "AI practice", icon: "check" }, { id: "history" as AppView, label: "Mock history", icon: "clock" }, { id: "leaderboard" as AppView, label: "Leaderboard", icon: "chart" }, { id: "study-materials" as AppView, label: "Study materials", icon: "materials" }, { id: "gpa-calculator" as AppView, label: "GPA Calculator", icon: "calculator" }];
  const personal = [{ id: "profile" as AppView, label: "My Profile", icon: "user" }, { id: "requests" as AppView, label: "Request a Course", icon: "request" }];
  return <div className="app-shell">
    <aside className={`student-sidebar ${sidebar ? "open" : ""}`}>
      <div className="sidebar-top"><Logo/><button className="sidebar-close" aria-label="Close menu" onClick={() => setSidebar(false)}><Icon name="close"/></button></div>
      <div className="side-label">STUDY SPACE</div>
      <nav>{nav.map((item) => <button key={item.id} className={`${view === item.id ? "active" : ""} ${item.id === "gpa-calculator" ? "gpa-calculator-nav" : ""}`} onClick={() => { setView(item.id); setSidebar(false); }}>{item.id === "study-materials" ? <BookOpen size={16} aria-hidden="true"/> : item.id === "gpa-calculator" ? <Calculator size={16} aria-hidden="true"/> : <Icon name={item.icon} />}{item.label}</button>)}</nav>
      <div className="side-label">YOUR SPACE</div>
      <nav>{personal.map((item) => <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => { setView(item.id); setSidebar(false); }}><Icon name={item.icon}/>{item.label}</button>)}<button onClick={() => { setView("contact"); setSidebar(false); }}><Icon name="phone"/>Contact Us</button></nav>
      <div className="sidebar-bottom"><div className="sidebar-tip"><Icon name="spark"/><strong>Study tip</strong><p>Small, consistent sessions beat last-minute cramming.</p></div><button className="side-logout" onClick={onLogout}><Icon name="logout"/>Log out</button></div>
    </aside>
    {sidebar && <button className="student-sidebar-backdrop" type="button" aria-label="Close menu" onClick={() => setSidebar(false)} />}
    <div className="shell-main"><header className="student-header"><button className="mobile-menu" aria-label="Open menu" onClick={() => setSidebar(true)}><Icon name="menu"/></button><Logo/><div className="student-header-actions"><NotificationCenter role="student" onSelect={onNotificationSelect}/><button className="student-header-username" aria-label="Open profile" title="Open profile" onClick={() => setView("profile")}>{user.username}</button><button className="logout-icon" aria-label="Log out" title="Log out" onClick={onLogout}><ExitIcon/></button></div></header><main className="workspace">{children}</main></div>
  </div>;
}

function PageHeading({ eyebrow, title, text, action }: { eyebrow?: string; title: string; text?: string; action?: React.ReactNode }) { return <div className="page-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{text && <p>{text}</p>}</div>{action}</div>; }

function FavoriteToggle({ active, onToggle, className = "", children }: { active: boolean; onToggle: () => void | Promise<void>; className?: string; children?: React.ReactNode }) {
  const [saving, setSaving] = useState(false);
  async function toggle() {
    if (saving) return;
    setSaving(true);
    try { await onToggle(); }
    finally { setSaving(false); }
  }
  return <button type="button" className={`${className} ${active ? "selected" : ""}`} disabled={saving} aria-busy={saving} aria-label={active ? "Remove saved course" : "Save course"} onClick={toggle}>{saving ? "…" : children ?? <Icon name="heart"/>}</button>;
}

function CourseCard({ course, onOpen, onMock, favorite, onFavorite, courseHref }: { course: Course; onOpen: () => void; onMock: () => void; favorite?: boolean; onFavorite?: () => void | Promise<void>; courseHref?: string }) {
  const description = course.description?.trim();
  return <article className={`course-card student-course-card${description ? " has-description" : ""}`}>
    <div className="course-card-top">
      <div className={`course-icon ${course.code.startsWith("ECO") ? "course-icon-blue" : course.code.startsWith("ACC") ? "course-icon-purple" : course.code.startsWith("MTH") ? "course-icon-yellow" : "course-icon-green"}`}>{course.code.slice(0, 1)}</div>
      {onFavorite && <FavoriteToggle className="favorite-button" active={!!favorite} onToggle={onFavorite}/>}
    </div>
    <div className="course-code">{course.code}</div>
    <h3>{course.title}</h3>
    {description && <p className="course-card-description">{description}</p>}
    <div className="course-card-meta">
      <span><Icon name="book"/> {course.questionCount} questions</span>
      <span><Icon name="clock"/> {course.moduleCount ?? 0} modules</span>
    </div>
    <div className="course-card-actions">
      {courseHref
        ? <Link className="button button-secondary" href={courseHref} prefetch>View course <Icon name="arrow"/></Link>
        : <Button variant="secondary" onClick={onOpen}>View course <Icon name="arrow"/></Button>}
      <button className="text-button" onClick={onMock}>Attempt mock</button>
    </div>
  </article>;
}

function StudyCourseCard({
  course,
  favorite,
  onCourse,
  onMock,
  onToggleSave,
  lastMock,
  removing = false,
  busy = false,
  courseHref,
}: {
  course: Course;
  favorite: boolean;
  onCourse: () => void;
  courseHref?: string;
  onMock: () => void;
  onToggleSave?: () => boolean | void | Promise<boolean | void>;
  lastMock?: number;
  removing?: boolean;
  busy?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const moduleCount = course.moduleCount ?? 0;
  const viewedModules = course.viewedModuleIds?.length ?? 0;
  const viewedUnits = course.viewedUnitIds?.length ?? 0;
  const hasProgress = viewedModules > 0 || viewedUnits > 0;
  const progressPercent = moduleCount
    ? Math.min(100, Math.round((viewedModules / moduleCount) * 100))
    : viewedUnits ? 100 : 0;

  async function toggleSave() {
    if (!onToggleSave || saving || removing) return;
    setSaving(true);
    try {
      await onToggleSave();
    } finally {
      setSaving(false);
    }
  }

  return <article className={`${savedStyles.card}${removing ? ` ${savedStyles.removing}` : ""}`}>
    <div className={savedStyles.cardTop}>
      <span className={savedStyles.letterTile}>{course.code.slice(0, 1)}</span>
      <div className={savedStyles.courseHeading}>
        <span className={savedStyles.courseCode}>{course.code}</span>
        <h2>{course.title}</h2>
      </div>
      {onToggleSave && <button
        type="button"
        className={`${savedStyles.savedPill} ${favorite ? "" : savedStyles.savePillNotSaved}`}
        aria-pressed={favorite}
        aria-label={favorite ? `Remove ${course.code} from saved courses` : `Save ${course.code}`}
        disabled={saving || removing || busy}
        onClick={() => void toggleSave()}
      >
        <Heart size={14} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
        <span>{saving ? (favorite ? "Removing…" : "Saving…") : favorite ? "Saved" : "Save"}</span>
      </button>}
    </div>
    <div className={savedStyles.stats}>
      {course.questionCount > 0
        ? <span><ListChecks size={14} aria-hidden="true" />{course.questionCount.toLocaleString("en-US")} question{course.questionCount === 1 ? "" : "s"}</span>
        : <span className={savedStyles.noQuestions}>No questions yet</span>}
      {moduleCount > 0 && <span><BookOpen size={14} aria-hidden="true" />{moduleCount.toLocaleString("en-US")} module{moduleCount === 1 ? "" : "s"}</span>}
      {lastMock !== undefined && <span className={savedStyles.lastMock}><Trophy size={14} aria-hidden="true" />Last mock {lastMock}%</span>}
    </div>
    {hasProgress && <div className={savedStyles.progress}>
      <div className={savedStyles.progressLabel}>
        <span>Your progress</span>
        <small>{viewedModules > 0
          ? `${viewedModules.toLocaleString("en-US")} of ${moduleCount.toLocaleString("en-US")} module${moduleCount === 1 ? "" : "s"} opened`
          : `${viewedUnits.toLocaleString("en-US")} unit${viewedUnits === 1 ? "" : "s"} opened`}</small>
      </div>
      <div className={savedStyles.progressTrack} aria-label={`${progressPercent}% progress`}><span style={{ width: `${progressPercent}%` }} /></div>
    </div>}
    <div className={savedStyles.actions}>
      {courseHref
        ? <Link className={savedStyles.secondaryAction} href={courseHref} prefetch>View course <ArrowRight size={15} aria-hidden="true" /></Link>
        : <button type="button" className={savedStyles.secondaryAction} onClick={onCourse}>View course <ArrowRight size={15} aria-hidden="true" /></button>}
      <button
        type="button"
        className={`${savedStyles.primaryAction}${course.questionCount < 1 ? ` ${savedStyles.disabledAction}` : ""}`}
        onClick={onMock}
        disabled={course.questionCount < 1}
        aria-disabled={course.questionCount < 1}
      >
        <Play size={14} aria-hidden="true" />Attempt mock
      </button>
    </div>
  </article>;
}

function Dashboard({ user, onView, onCourse, onMock, onViewAll, courses, favorites, renderDatabase, onAttempt }: { user: User; onView: (view: AppView) => void; onCourse: (course: Course) => void; onMock: (course: Course) => void; onViewAll: () => void; courses: Course[]; favorites: Course[]; renderDatabase: boolean; onAttempt: (item: Attempt) => void }) {
  if (renderDatabase) return <StudentDashboard user={user} courses={courses} onView={onView} onCourse={onCourse} onViewAll={onViewAll} onAttempt={onAttempt} savedCount={favorites.length}/>;
  const attempts = sampleAttempts;
  return <div className="dashboard-page">
    <div className="dashboard-top"><div style={{ width: "100%" }}><p className="date-line">Tuesday, September 9, 2026</p><h1>Welcome back, {user.username} <span className="wave">✦</span></h1><p className="heading-muted">Ready for a little progress today?</p><DashboardCourseSearch courses={courses}/></div></div>
    <div className="metric-grid">
      <Metric label="Mocks completed" value="12" trend="+18%" note="vs. last month" tone="green" icon="check"/>
      <Metric label="Average score" value="82%" trend="+6.4%" note="across all mocks" tone="blue" icon="chart"/>
      <Metric label="Saved Courses" value={`${favorites.length} course${favorites.length === 1 ? "" : "s"}`} trend="Saved" note="in study space" tone="orange" icon="heart" onClick={() => onView("saved")}/>
    </div>
    <div className="workspace-grid">
      <section className="main-column">
        <div className="section-row"><div><h2>Continue studying</h2><p>Pick up where you left off.</p></div><button className="link-button" onClick={onViewAll}>View all courses <Icon name="arrow"/></button></div>
        <div className="continue-card"><div className="continue-course-icon">E</div><div className="continue-content"><div className="course-code">ECO231 · MODULE 3 OF 4</div><h3>Micro Economic Theory I</h3><div className="progress-line"><span style={{ width: "72%" }}/></div><small>72% complete <b>·</b> 18 min left</small></div><Button onClick={() => onCourse(courses[0])}>Continue <Icon name="arrow"/></Button></div>
        <div className="section-row gap-top"><div><h2>Recently attempted</h2><p>Your last 10 mock attempts.</p></div><button className="link-button" onClick={() => onView("history")}>View history <Icon name="arrow"/></button></div>
        <div className="attempt-list">{attempts.map((item) => <AttemptRow key={item.attempt.id} item={item} onClick={() => onView("result")}/>)}</div>
      </section>
      <aside className="right-column">
        <div className="progress-card"><div className="section-row"><div><h2>Weekly progress</h2><p>Keep building your rhythm.</p></div><span className="round-icon"><Icon name="chart"/></span></div><div className="progress-score"><strong>82%</strong><span>weekly average</span><i>↗ 12.5%</i></div><div className="big-chart"><div className="chart-grid-lines"><i/><i/><i/><i/></div><div className="chart-fill"/><div className="chart-line"><i/><i/><i/><i/><i/><i/><i/></div></div><div className="chart-days"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div></div>
        <div className="favorites-mini"><div className="section-row"><div><button className="saved-mini-title" onClick={() => onView("saved")}>My courses</button><button className="saved-mini-subtitle" onClick={() => onView("saved")}>Your saved courses</button></div><button className="link-button" onClick={() => onView("saved")}>See all <Icon name="arrow"/></button></div>{favorites.length ? favorites.slice(0, 3).map((course) => <button className="mini-course" key={course.id} onClick={() => onCourse(course)}><span className="mini-course-icon">{course.code[0]}</span><span><strong>{course.code}</strong><small>{course.title}</small></span><Icon name="arrow"/></button>) : <button className="mini-course-empty" onClick={() => onView("courses")}>Browse courses <Icon name="arrow"/></button>}</div>
      </aside>
    </div>
    <section className="discover-section"><div className="section-row"><div><h2>Explore available courses</h2><p>There is always something new to learn.</p></div><button className="link-button" onClick={onViewAll}>See all courses <Icon name="arrow"/></button></div><div className="card-grid compact-grid">{courses.slice(0, 3).map((course) => <CourseCard key={course.id} course={course} onOpen={() => onCourse(course)} onMock={() => onMock(course)} favorite={favorites.some((f) => f.id === course.id)}/>)}</div></section>
  </div>;
}
function Metric({ label, value, trend, note, tone, icon, onClick }: { label: string; value: string; trend: string; note: string; tone: string; icon: string; onClick?: () => void }) { return <div className={onClick ? "metric-card clickable" : "metric-card"} onClick={onClick} role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(); } } : undefined}><div className={`metric-icon ${tone}`}><Icon name={icon}/></div><div><span>{label}</span><strong>{value}</strong><small><b className={tone === "orange" ? "neutral" : "positive"}>{trend}</b> {note}</small></div></div>; }
function AttemptRow({ item, onClick }: { item: Attempt; onClick: () => void }) { return <button className="attempt-row" onClick={onClick}><span className="attempt-course-icon">{item.course.code[0]}</span><span className="attempt-info"><strong>{item.course.code}</strong><small>{item.course.title}</small></span><span className="attempt-date">{new Date(item.attempt.startedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</span><span className="attempt-score"><strong>{item.attempt.correctAnswers}/{item.attempt.totalQuestions}</strong><small>{item.attempt.percentage}%</small></span><Icon name="arrow"/></button>; }

function CourseLibrary({ courses, onCourse, onMock, favorites, onFavorite, loading = false, error = "", initialQuery = "" }: { courses: Course[]; onCourse: (course: Course) => void; onMock: (course: Course) => void; favorites: Course[]; onFavorite: (course: Course) => void | Promise<void>; loading?: boolean; error?: string; initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [searchFocused, setSearchFocused] = useState(false);
  const filtered = useMemo(() => {
    const normalized = normalizeCourseSearchText(query);
    return courses
      .filter((course) => normalizeCourseSearchText(`${course.code} ${course.title}`).includes(normalized))
      .sort((first, second) => first.title.localeCompare(second.title, undefined, { sensitivity: "base" }));
  }, [courses, query]);
  return <div>
    <PageHeading eyebrow="YOUR STUDY LIBRARY" title="All courses" text="Find your next focus area and start learning at your pace."/>
    <div className="library-search-wrap">
      <div className="library-toolbar"><SearchField id="library-search" value={query} onChange={setQuery} onFocus={() => setSearchFocused(true)} placeholder="Search Courses"/><span>{filtered.length} courses available</span></div>
      {searchFocused && query.trim() && <div className="autocomplete library-autocomplete" role="listbox" aria-label="Matching courses">{filtered.slice(0, 8).map((course) => <button type="button" role="option" aria-selected={false} key={course.id} onMouseDown={(event) => event.preventDefault()} onClick={() => { setSearchFocused(false); onCourse(course); }}><span className="mini-course-icon">{course.code[0]}</span><span><strong>{course.code}</strong><small>{course.title}</small></span><Icon name="arrow"/></button>)}{!filtered.length && <div className="autocomplete-empty">No results found</div>}</div>}
    </div>
    {error ? <div className="form-error" role="alert">{error}</div> : loading ? <div className="loading-state" role="status"><span className="loader"/> Loading courses…</div> : <>
      <div className="card-grid library-grid">{filtered.map((course) => <CourseCard key={course.id} course={course} onOpen={() => onCourse(course)} onMock={() => onMock(course)} favorite={favorites.some((favorite) => favorite.id === course.id)} onFavorite={() => onFavorite(course)} courseHref={`/courses/${encodeURIComponent(course.id)}`}/>)}</div>
      {filtered.length === 0 && <CourseSearchEmptyState searchQuery={query}/>}
    </>}
  </div>;
}

function StudentCourseLibrary({
  courses,
  favorites,
  onCourse,
  onMock,
  onFavorite,
  loading,
  error,
  initialQuery = "",
  onRetry,
}: {
  courses: Course[];
  favorites: Course[];
  onCourse: (course: Course) => void;
  onMock: (course: Course) => void;
  onFavorite: (course: Course) => boolean | void | Promise<boolean | void>;
  loading: boolean;
  error: string;
  initialQuery?: string;
  onRetry: () => void | Promise<void>;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<"all" | "saved" | "questions">("all");
  const [sort, setSort] = useState<"az" | "questions" | "recent">("az");
  const [sortOpen, setSortOpen] = useState(false);
  const [pendingSaves, setPendingSaves] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState("");
  const normalizedQuery = normalizeCourseSearchText(query);
  const savedIds = useMemo(() => new Set(favorites.map((course) => course.id)), [favorites]);
  const savedCount = favorites.length;
  const questionCount = courses.filter((course) => course.questionCount > 0).length;
  const hasCreatedDates = courses.some((course) => Boolean(course.createdAt));
  const sortLabel = sort === "questions" ? "Most questions" : sort === "recent" ? "Recently added" : "A–Z";

  const filteredCourses = useMemo(() => {
    const matches = courses.filter((course) => {
      if (filter === "saved" && !savedIds.has(course.id)) return false;
      if (filter === "questions" && course.questionCount < 1) return false;
      return normalizeCourseSearchText(`${course.code} ${course.title}`).includes(normalizedQuery);
    });
    const byTitle = (first: Course, second: Course) =>
      `${first.title} ${first.code}`.localeCompare(`${second.title} ${second.code}`, undefined, { sensitivity: "base" });
    if (sort === "questions") {
      return matches.sort((first, second) => second.questionCount - first.questionCount || byTitle(first, second));
    }
    if (sort === "recent" && hasCreatedDates) {
      return matches.sort((first, second) =>
        (Date.parse(second.createdAt ?? "") || 0) - (Date.parse(first.createdAt ?? "") || 0) || byTitle(first, second),
      );
    }
    return matches.sort(byTitle);
  }, [courses, filter, hasCreatedDates, normalizedQuery, savedIds, sort]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function toggleSave(course: Course) {
    if (pendingSaves.has(course.id)) return;
    setPendingSaves((current) => new Set(current).add(course.id));
    try {
      const succeeded = await onFavorite(course);
      setToast(succeeded === false
        ? "Could not update saved course. Please try again."
        : savedIds.has(course.id) ? "Removed from saved courses" : "Saved");
    } catch {
      setToast("Could not update saved course. Please try again.");
    } finally {
      setPendingSaves((current) => {
        const next = new Set(current);
        next.delete(course.id);
        return next;
      });
    }
  }

  const requestHref = getStudentViewHref("requests") ?? "/dashboard?view=requests";
  return <div className={courseLibraryStyles.page}>
    <header className={courseLibraryStyles.header}>
      <div className={courseLibraryStyles.eyebrow}>YOUR STUDY LIBRARY</div>
      <h1>All courses</h1>
      <p>Find your next focus area and start learning at your pace.</p>
    </header>

    <div className={courseLibraryStyles.toolbar}>
      <div className={courseLibraryStyles.search}>
        <Search size={18} aria-hidden="true" />
        <label className={courseLibraryStyles.visuallyHidden} htmlFor="all-course-search">Search by code or title</label>
        <input
          id="all-course-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by code or title"
        />
        {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={16} aria-hidden="true" /></button>}
      </div>
      <div className={courseLibraryStyles.sortWrap}>
        <button type="button" className={courseLibraryStyles.sortButton} aria-haspopup="menu" aria-expanded={sortOpen} onClick={() => setSortOpen((open) => !open)}>
          <SlidersHorizontal size={16} aria-hidden="true" /><span>{sortLabel}</span><ChevronDown size={15} aria-hidden="true" />
        </button>
        {sortOpen && <div className={courseLibraryStyles.sortMenu} role="menu" aria-label="Sort courses">
          {([
            ["az", "A to Z"],
            ["questions", "Most questions"],
            ...(hasCreatedDates ? [["recent", "Recently added"] as const] : []),
          ] as const).map(([value, label]) => <button
            type="button"
            role="menuitemradio"
            aria-checked={sort === value}
            className={sort === value ? courseLibraryStyles.sortActive : ""}
            key={value}
            onClick={() => { setSort(value); setSortOpen(false); }}
          >{label}</button>)}
        </div>}
      </div>
    </div>

    <div className={courseLibraryStyles.filters} role="group" aria-label="Filter courses" aria-live="polite">
      {([
        ["all", "All", courses.length],
        ["saved", "Saved", savedCount],
        ["questions", "With questions", questionCount],
      ] as const).map(([value, label, count]) => <button
        type="button"
        key={value}
        aria-pressed={filter === value}
        onClick={() => setFilter(value)}
      ><span>{label} {count.toLocaleString("en-US")}</span></button>)}
    </div>

    <p className={courseLibraryStyles.resultCount} aria-live="polite" aria-atomic="true">
      {filteredCourses.length.toLocaleString("en-US")} course{filteredCourses.length === 1 ? "" : "s"}
    </p>

    {loading ? <div className={savedStyles.grid} role="status" aria-label="Loading courses">
      {Array.from({ length: 4 }, (_, index) => <div className={savedStyles.skeletonCard} key={index}><span /><span /><span /><i /></div>)}
    </div> : error ? <div className={savedStyles.errorState} role="alert">
      <p>{error}</p><button type="button" onClick={() => void onRetry()}><RotateCcw size={14} aria-hidden="true" />Retry</button>
    </div> : <>
      {filteredCourses.length > 0 ? <div className={savedStyles.grid}>
        {filteredCourses.map((course) => <StudyCourseCard
          key={course.id}
          course={course}
          favorite={savedIds.has(course.id)}
          onCourse={() => onCourse(course)}
          onMock={() => onMock(course)}
          onToggleSave={() => toggleSave(course)}
        />)}
      </div> : <div className={courseLibraryStyles.emptyState}>
        {filter === "saved" && savedCount === 0 && !query.trim()
          ? <><Heart size={23} aria-hidden="true" /><h2>You haven&apos;t saved any courses yet</h2><button type="button" onClick={() => setFilter("all")}>View all courses <ArrowRight size={14} aria-hidden="true" /></button></>
          : filter === "questions" && questionCount === 0 && !query.trim()
            ? <><ListChecks size={23} aria-hidden="true" /><h2>No courses with questions yet</h2></>
            : <><Search size={23} aria-hidden="true" /><h2>No courses match your search</h2><button type="button" onClick={() => setQuery("")}><X size={14} aria-hidden="true" />Clear search</button></>}
      </div>}
      <aside className={courseLibraryStyles.requestCard}>
        <span className={courseLibraryStyles.requestIcon}><FilePlus2 size={20} aria-hidden="true" /></span>
        <div><strong>Can&apos;t find your course?</strong><p>Tell us the code and title and we&apos;ll review it.</p></div>
        <Link href={requestHref}>Request <ArrowRight size={14} aria-hidden="true" /></Link>
      </aside>
    </>}

    <div className={savedStyles.toast} role="status" aria-live="polite" aria-atomic="true">{toast}</div>
  </div>;
}

function SavedCourses({
  favorites,
  onCourse,
  onMock,
  onFavorite,
  onBrowse,
  loading = false,
  error = "",
  onRetry,
}: {
  favorites: Course[];
  onCourse: (course: Course) => void;
  onMock: (course: Course) => void;
  onFavorite: (course: Course, restoreIndex?: number) => boolean | Promise<boolean>;
  onBrowse: () => void;
  loading?: boolean;
  error?: string;
  onRetry?: () => void | Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"recent" | "az" | "questions">("recent");
  const [sortOpen, setSortOpen] = useState(false);
  const [removingId, setRemovingId] = useState("");
  const [undoCourse, setUndoCourse] = useState<{ course: Course; index: number } | null>(null);
  const [toast, setToast] = useState("");
  const [mockScores, setMockScores] = useState<Record<string, number>>({});
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    requestJson<{ attempts: Attempt[] }>("/api/mock/history", { cache: "no-store" })
      .then((data) => {
        if (!active) return;
        const scores: Record<string, number> = {};
        for (const item of data.attempts) {
          const courseId = item.attempt.courseId ?? item.course.id;
          if (courseId && scores[courseId] === undefined) scores[courseId] = item.attempt.percentage;
        }
        setMockScores(scores);
      })
      .catch(() => {
        if (active) setMockScores({});
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => () => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
  }, []);

  const normalizedQuery = normalizeCourseSearchText(query);
  const filtered = useMemo(() => {
    const matches = favorites.filter((course) =>
      normalizeCourseSearchText(`${course.code} ${course.title}`).includes(normalizedQuery),
    );
    if (sort === "az") return [...matches].sort((first, second) => `${first.code} ${first.title}`.localeCompare(`${second.code} ${second.title}`, undefined, { sensitivity: "base" }));
    if (sort === "questions") return [...matches].sort((first, second) => (second.questionCount ?? 0) - (first.questionCount ?? 0));
    return [...matches].sort((first, second) => {
      const firstTime = first.savedAt ? new Date(first.savedAt).getTime() : 0;
      const secondTime = second.savedAt ? new Date(second.savedAt).getTime() : 0;
      if (firstTime && secondTime) return secondTime - firstTime;
      return favorites.indexOf(second) - favorites.indexOf(first);
    });
  }, [favorites, normalizedQuery, sort]);

  const sortLabel = sort === "az" ? "A to Z" : sort === "questions" ? "Most questions" : "Recent";

  async function removeCourse(course: Course) {
    if (removingId) return;
    const index = favorites.findIndex((item) => item.id === course.id);
    setRemovingId(course.id);
    await new Promise((resolve) => window.setTimeout(resolve, 180));
    try {
      const success = await onFavorite(course);
      if (success === false) {
        setRemovingId("");
        setToast("Could not remove the course. Please try again.");
        return;
      }
      setRemovingId("");
      setUndoCourse({ course, index });
      setToast("Removed from saved courses");
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setUndoCourse(null), 5000);
    } catch {
      setRemovingId("");
      setToast("Could not remove the course. Please try again.");
    }
  }

  async function undoRemove() {
    if (!undoCourse) return;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    const { course, index } = undoCourse;
    setUndoCourse(null);
    try {
      const success = await onFavorite(course, index);
      if (success === false) throw new Error("Could not restore saved course.");
      setToast("Course restored");
    } catch {
      setToast("Could not restore the course.");
    }
  }

  return <div className={savedStyles.page}>
    <header className={savedStyles.header}>
      <div className={savedStyles.headerTop}>
        <div>
          <div className={savedStyles.eyebrow}>STUDY SPACE</div>
          <div className={savedStyles.titleRow}><h1>Saved courses</h1><span className={savedStyles.countPill} aria-live="polite" aria-label={`${favorites.length} saved courses`}>{favorites.length}</span></div>
          <p>Everything you bookmarked, ready for your next focused session.</p>
        </div>
        <button type="button" className={savedStyles.browsePill} onClick={onBrowse}>
          <Compass size={16} aria-hidden="true" /><span>Browse all courses</span><ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </header>

    {favorites.length > 0 && !loading && !error && <div className={savedStyles.toolbar}>
      <label className={savedStyles.searchWrap}>
        <Search size={18} aria-hidden="true" />
        <span className={savedStyles.visuallyHidden}>Search saved courses</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search saved courses"
          aria-label="Search saved courses"
        />
        {query && <button type="button" className={savedStyles.clearSearch} onClick={() => setQuery("")} aria-label="Clear search"><X size={16} aria-hidden="true" /></button>}
      </label>
      <div className={savedStyles.sortWrap}>
        <button type="button" className={savedStyles.sortButton} aria-label={`Sort saved courses: ${sortLabel}`} aria-haspopup="menu" aria-expanded={sortOpen} onClick={() => setSortOpen((open) => !open)}>
          <SlidersHorizontal size={16} aria-hidden="true" /><span>{sortLabel}</span><ChevronDown size={15} aria-hidden="true" />
        </button>
        {sortOpen && <div className={savedStyles.sortMenu} role="menu" aria-label="Sort saved courses">
          {([["recent", "Recently saved"], ["az", "A to Z"], ["questions", "Most questions"]] as const).map(([value, label]) =>
            <button type="button" role="menuitemradio" aria-checked={sort === value} className={sort === value ? savedStyles.sortActive : ""} key={value} onClick={() => { setSort(value); setSortOpen(false); }}>{label}</button>,
          )}
        </div>}
      </div>
    </div>}

    {error ? <div className={savedStyles.errorState} role="alert">
      <p>{error}</p><button type="button" onClick={() => void onRetry?.()}>Retry</button>
    </div> : loading ? <div className={savedStyles.grid} role="status" aria-label="Loading saved courses">
      {Array.from({ length: 3 }, (_, index) => <div className={savedStyles.skeletonCard} key={index}><span /><span /><span /><i /></div>)}
    </div> : !favorites.length ? <div className={savedStyles.emptyState}>
      <span className={savedStyles.emptyHeart}><Heart size={25} fill="#c0444c" aria-hidden="true" /></span>
      <h2>No saved courses yet</h2>
      <p>Tap the heart on any course to keep it here for quick access.</p>
      <button type="button" className={savedStyles.emptyBrowse} onClick={onBrowse}><Compass size={17} aria-hidden="true" />Browse all courses</button>
    </div> : normalizedQuery && filtered.length === 0 ? <div className={savedStyles.emptyState}>
      <Search size={24} aria-hidden="true" />
      <h2>No saved courses match your search</h2>
      <button type="button" className={savedStyles.clearLink} onClick={() => setQuery("")}>Clear search</button>
    </div> : <div className={savedStyles.grid}>
      {filtered.map((course) => <StudyCourseCard
        key={course.id}
        course={course}
        favorite
        onCourse={() => onCourse(course)}
        courseHref={`/courses/${encodeURIComponent(course.id)}`}
        onMock={() => onMock(course)}
        onToggleSave={() => removeCourse(course)}
        lastMock={mockScores[course.id]}
        removing={removingId === course.id}
        busy={Boolean(removingId)}
      />)}
    </div>}

    <div className={savedStyles.toast} role="status" aria-live="polite" aria-atomic="true">
      {undoCourse && toast === "Removed from saved courses" ? <><span>{toast}</span><button type="button" onClick={() => void undoRemove()}>Undo</button></>
        : toast ? <span>{toast}</span> : null}
    </div>
  </div>;
}

function LegacySetup({ course, onBack, onStart }: { course: Course; onBack: () => void; onStart: (count: number, minutes: number, questionType: "MCQ" | "FBQ" | "MIXED") => void }) {
  const available = Math.max(1, course.questionCount);
  const [countText, setCountText] = useState(String(Math.min(20, available)));
  const [minText, setMinText] = useState("20");
  const [questionType, setQuestionType] = useState<"MCQ" | "FBQ" | "MIXED">("MIXED");
  const choices = [10, 20, 50, 70, 100];
  const parsedCount = Number(countText);
  const parsedMin = Number(minText);
  const countValid = Number.isInteger(parsedCount) && parsedCount >= 1 && parsedCount <= available;
  const minValid = Number.isInteger(parsedMin) && parsedMin >= 1;

  function normalizeCount() {
    const value = Number(countText);
    if (!Number.isFinite(value) || value < 1) setCountText("1");
    else if (value > available) setCountText(String(available));
    else setCountText(String(Math.floor(value)));
  }

  function normalizeMin() {
    const value = Number(minText);
    if (!Number.isFinite(value) || value < 1) setMinText("1");
    else setMinText(String(Math.floor(value)));
  }

  return <div className="setup-page"><button className="back-link" onClick={onBack}><Icon name="arrow"/> Back to {course.code}</button><div className="setup-wrap"><div className="eyebrow">MOCK SETUP</div><h1>Ready when you are.</h1><p>Set your pace for <strong>{course.code} · {course.title}</strong>.</p>{available < 10 && <div className="setup-warning"><Icon name="check"/> Only {available} question{available === 1 ? "" : "s"} available for this course — your mock will use {available}.</div>}<div className="setup-grid"><div className="setup-card"><span className="setup-number">01</span><h2>How many questions?</h2><p>Choose a question count that matches your study time.</p><div className="time-options question-options">{choices.map((count) => <button type="button" disabled={count > available} className={countText === String(count) ? "selected" : ""} onClick={() => setCountText(String(count))} key={count}><span>{count}</span><small>{count === 10 ? "Quick drill" : count === 70 ? "Recommended" : count === 100 ? "Full bank" : "Question set"} · questions</small></button>)}</div><label className="custom-input">Custom<input type="number" min="1" max={available} value={countText} onChange={(event) => setCountText(event.target.value)} onBlur={normalizeCount}/>{!countValid && <span className="availability no">Enter 1–{available}</span>}</label></div><div className="setup-card"><span className="setup-number">02</span><h2>Set your timer</h2><p>Take the time you need. You can submit early anytime.</p><div className="time-options">{[[10,10],[20,20],[50,45],[70,60],[100,90]].map(([questions, minutes]) => <button type="button" className={minText === String(minutes) && countText === String(Math.min(questions, available)) ? "selected" : ""} onClick={() => { setCountText(String(Math.min(questions, available))); setMinText(String(minutes)); }} key={minutes}><span>{minutes}</span><small>minutes · {Math.min(questions, available)} questions</small></button>)}</div><label className="custom-input">Custom time (minutes)<input type="number" min="1" value={minText} onChange={(event) => setMinText(event.target.value)} onBlur={normalizeMin}/>{!minValid && <span className="availability no">Enter 1 or more</span>}</label></div><div className="setup-card"><span className="setup-number">03</span><h2>Question type</h2><p>Choose how you want to practice.</p><div className="time-options question-type-options">{([["MCQ", "Multiple Choice (MCQ)"], ["FBQ", "Fill in the Blank (FBQ)"], ["MIXED", "Mixed"]] as const).map(([value, label]) => <button type="button" aria-pressed={questionType === value} className={questionType === value ? "selected" : ""} onClick={() => setQuestionType(value)} key={value}><span>{label}</span></button>)}</div></div></div><div className="setup-footer"><div><Icon name="check"/><span><strong>Questions are randomly selected</strong><small>Correct answers stay hidden until you submit.</small></span></div><Button onClick={() => onStart(parsedCount, parsedMin, questionType)} disabled={!countValid || !minValid}>Start mock <Icon name="arrow"/></Button></div></div></div>;
}

function QuestionPalette({ questions, current, answers, flaggedQuestionIds, onSelect }: { questions: MockQuestion[]; current: number; answers: Record<string, string>; flaggedQuestionIds: string[]; onSelect: (index: number) => void }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const previousPageRef = useRef(Math.floor(current / 10));
  const dragRef = useRef({ active: false, moved: false, startX: 0, scrollLeft: 0 });

  useEffect(() => {
    const pageIndex = Math.floor(current / 10);
    if (pageIndex !== previousPageRef.current) {
      stripRef.current?.scrollTo({ left: pageIndex * (stripRef.current?.clientWidth ?? 0), behavior: "smooth" });
      previousPageRef.current = pageIndex;
    }
  }, [current]);

  useEffect(() => {
    function moveStrip(event: MouseEvent) {
      if (!dragRef.current.active) return;
      const delta = event.clientX - dragRef.current.startX;
      if (Math.abs(delta) > 4) dragRef.current.moved = true;
      if (dragRef.current.moved && stripRef.current) {
        event.preventDefault();
        stripRef.current.scrollLeft = dragRef.current.scrollLeft - delta;
      }
    }

    function stopDragging() {
      dragRef.current.active = false;
      if (dragRef.current.moved) window.setTimeout(() => { dragRef.current.moved = false; }, 0);
    }

    window.addEventListener("mousemove", moveStrip);
    window.addEventListener("mouseup", stopDragging);
    return () => {
      window.removeEventListener("mousemove", moveStrip);
      window.removeEventListener("mouseup", stopDragging);
    };
  }, []);

  function selectQuestion(index: number) {
    const strip = stripRef.current;
    const tile = strip?.children.item(index) as HTMLButtonElement | null;
    if (strip && tile) {
      const tileBounds = tile.getBoundingClientRect();
      const stripBounds = strip.getBoundingClientRect();
      const tileLeft = tileBounds.left;
      const tileRight = tileBounds.right;
      const visibleLeft = stripBounds.left;
      const visibleRight = stripBounds.right;
      if (tileLeft < visibleLeft || tileRight > visibleRight) {
        const pageIndex = Math.floor(index / 10);
        strip.scrollTo({ left: pageIndex * strip.clientWidth, behavior: "smooth" });
      }
    }
    onSelect(index);
  }

  return (
    <div
      ref={stripRef}
      className="question-dots"
      onMouseDown={(event) => {
        dragRef.current = { active: true, moved: false, startX: event.clientX, scrollLeft: event.currentTarget.scrollLeft };
      }}
      onClickCapture={(event) => {
        if (!dragRef.current.moved) return;
        event.preventDefault();
        event.stopPropagation();
        dragRef.current.moved = false;
      }}
    >
      {questions.map((item, index) => (
        <button
          type="button"
          key={item.id}
          aria-label={`Go to question ${index + 1}${answers[item.id]?.trim() ? ", answered" : ""}${flaggedQuestionIds.includes(item.id) ? ", flagged" : ""}`}
          aria-current={current === index ? "step" : undefined}
          className={`${current === index ? "current" : ""} ${answers[item.id]?.trim() ? "answered" : ""} ${flaggedQuestionIds.includes(item.id) ? "flagged" : ""}`.trim()}
          onClick={() => selectQuestion(index)}
        >
          {index + 1}
        </button>
      ))}
    </div>
  );
}

function MockScreen({ course, questions, durationMinutes, userId, attemptId, initialFlaggedQuestionIds, onSubmit }: { course: Course; questions: MockQuestion[]; durationMinutes: number; userId: string; attemptId: string; initialFlaggedQuestionIds: string[]; onSubmit: (answers: Record<string, string>, timeUsed: number) => Promise<void> }) {
  const durationSeconds = Math.max(1, Math.floor(durationMinutes * 60));
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [seconds, setSeconds] = useState(durationSeconds);
  const [confirm, setConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<string[]>(initialFlaggedQuestionIds);
  const [flaggingQuestionIds, setFlaggingQuestionIds] = useState<string[]>([]);
  const [flagError, setFlagError] = useState("");
  const answersRef = useRef(answers);
  const secondsRef = useRef(durationSeconds);
  const submissionLockRef = useRef(false);
  const onSubmitRef = useRef(onSubmit);

  const question = questions[current];
  const submitAnswers = useCallback(async (timeUsed = Math.max(1, durationSeconds - secondsRef.current)) => {
    if (submissionLockRef.current) return;
    submissionLockRef.current = true;
    setIsSubmitting(true);
    setSubmitError("");
    try {
      await onSubmitRef.current(answersRef.current, timeUsed);
      try {
        window.localStorage.removeItem(`nounstudyhub_cached_exam_${attemptId}`);
      } catch (storageError) {
        console.error("Could not clear the submitted mock answer cache.", storageError);
      }
    } catch (error) {
      const cachedState = JSON.stringify({ answers: answersRef.current, timeUsed });
      try {
        window.localStorage.setItem(`nounstudyhub_cached_exam_${attemptId}`, cachedState);
      } catch (storageError) {
        console.error("Could not cache the mock answers after submission failed.", storageError);
      }
      console.error("Mock submission failed.", error);
      setSubmitError("Submission failed due to a network hiccup. Retrying...");
      setConfirm(true);
      submissionLockRef.current = false;
    } finally {
      setIsSubmitting(false);
    }
  }, [attemptId, durationSeconds]);

  useEffect(() => {
    onSubmitRef.current = onSubmit;
  }, [onSubmit]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = secondsRef.current - 1;
      secondsRef.current = next;
      setSeconds(next);

      if (next <= 0) {
        window.clearInterval(timer);
        void submitAnswers(durationSeconds);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [durationSeconds, submitAnswers]);

  const mins = Math.floor(seconds / 60).toString().padStart(2, "0");
  const secs = (seconds % 60).toString().padStart(2, "0");
  const answered = Object.values(answers).filter((answer) => answer.trim()).length;
  function setAnswer(value: string) {
    setAnswers((currentAnswers) => {
      const next = { ...currentAnswers, [question.id]: value };
      answersRef.current = next;
      return next;
    });
  }

  async function flagQuestion(questionId: string) {
    if (!userId || flaggedQuestionIds.includes(questionId) || flaggingQuestionIds.includes(questionId)) return;
    setFlagError("");
    setFlaggingQuestionIds((currentIds) => [...currentIds, questionId]);
    try {
      await requestJson("/api/mock/flag", {
        method: "POST",
        body: JSON.stringify({ questionId, courseId: course.id, userId, reason: "Flagged during mock" }),
      });
      setFlaggedQuestionIds((currentIds) => currentIds.includes(questionId) ? currentIds : [...currentIds, questionId]);
    } catch (error) {
      setFlagError(error instanceof Error ? error.message : "Could not flag this question.");
    } finally {
      setFlaggingQuestionIds((currentIds) => currentIds.filter((id) => id !== questionId));
    }
  }

  if (!question) {
    return <EmptyState title="No questions available" text="This mock has no questions to display." />;
  }

  function submitConfirmed() {
    void submitAnswers();
  }

  return (
    <div className="mock-page">
      <header className="mock-header">
        <Logo />
        <div>
          <span className="mock-course-code">{course.code}</span>
          <strong>{course.title}</strong>
        </div>
        <div className={`mock-timer ${seconds < 60 ? "urgent" : ""}`}>
          <Icon name="clock" />
          <span>{mins}:{secs}</span>
          <small>remaining</small>
        </div>
      </header>
      <div className="mock-body">
        <aside className="question-nav mock-desktop-sidebar">
          <div className="question-palette-card" aria-label="Question palette">
            <div className="question-palette-heading">
              <strong>Questions</strong>
              <small>{answered} of {questions.length} answered</small>
            </div>
            <QuestionPalette questions={questions} current={current} answers={answers} flaggedQuestionIds={flaggedQuestionIds} onSelect={setCurrent} />
            <div className="nav-legend">
              <span><i className="answered" /> Answered</span>
              <span><i /> Not answered</span>
            </div>
          </div>
          <Button className="mock-submit-bottom" onClick={() => setConfirm(true)}>
            Submit Mock <Icon name="arrow" />
          </Button>
        </aside>
        <main className="question-stage">
          <div className="question-topline">
            <span>QUESTION {String(current + 1).padStart(2, "0")} <b>/ {String(questions.length).padStart(2, "0")}</b></span>
            <span><Icon name="spark" /> Take your time</span>
          </div>
          <div className="question-card">
            <div className="question-card-heading">
              <span className="question-type-label">
                {question.questionType === "FBQ" ? "FILL IN THE BLANK" : question.questionType === "TF" ? "TRUE / FALSE" : "MULTIPLE CHOICE"}
              </span>
              <button
                type="button"
                className={`mock-question-flag ${flaggedQuestionIds.includes(question.id) ? "flagged" : ""}`}
                aria-label={flaggedQuestionIds.includes(question.id) ? "Question flagged" : "Flag this question"}
                aria-pressed={flaggedQuestionIds.includes(question.id)}
                title={flaggedQuestionIds.includes(question.id) ? "Question flagged" : "Flag question"}
                disabled={!userId || flaggedQuestionIds.includes(question.id) || flaggingQuestionIds.includes(question.id)}
                onClick={() => void flagQuestion(question.id)}
              >
                {flaggingQuestionIds.includes(question.id) ? <span className="mock-flag-spinner" aria-hidden="true" /> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4m0 1h12l-2.4 4L17 13H5" /></svg>}
              </button>
            </div>
            {flagError && <p className="mock-flag-error" role="alert">{flagError}</p>}
            <h1>{question.question}</h1>
            {question.questionType === "FBQ" ? (
              <label className="fbq-answer">
                Your answer
                <input
                  type="text"
                  autoComplete="off"
                  value={answers[question.id] ?? ""}
                  onChange={(event) => setAnswer(event.target.value)}
                  placeholder="Type your answer"
                />
              </label>
            ) : (
              <div className="answer-options">
                {(["A", "B", "C", "D"] as const).map((letter) => {
                  const text = question.options?.[letter];
                  if (typeof text !== "string") return null;
                  return (
                    <label className={`answer-radio ${answers[question.id] === letter ? "selected" : ""}`} key={letter}>
                      <input
                        type="radio"
                        name={`question-${question.id}`}
                        value={letter}
                        checked={answers[question.id] === letter}
                        onChange={() => setAnswer(letter)}
                      />
                      <span>{letter}</span>
                      <p>{text}</p>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
          <div className="question-footer">
            <Button variant="light" disabled={current === 0} onClick={() => setCurrent(Math.max(0, current - 1))}>
              ← Previous
            </Button>
            <Button
              className="mock-next-button"
              disabled={current === questions.length - 1}
              onClick={() => setCurrent((value) => Math.min(questions.length - 1, value + 1))}
            >
              Next →
            </Button>
          </div>
          <section className="question-palette-card mock-mobile-palette" aria-label="Question palette">
            <div className="question-palette-heading">
              <strong>Questions</strong>
              <small>{answered} of {questions.length} answered</small>
            </div>
            <QuestionPalette questions={questions} current={current} answers={answers} flaggedQuestionIds={flaggedQuestionIds} onSelect={setCurrent} />
            <div className="nav-legend">
              <span><i className="answered" /> Answered</span>
              <span><i /> Not answered</span>
            </div>
          </section>
          <Button className="mock-submit-bottom mock-mobile-submit" onClick={() => setConfirm(true)}>
            Submit Mock <Icon name="arrow" />
          </Button>
        </main>
      </div>
      {confirm && (
        <div className="confirm-overlay" role="presentation">
          <div className="confirm-card" role="dialog" aria-modal="true" aria-labelledby="mock-submit-title">
            <span className="confirm-icon"><Icon name="check" /></span>
            <h2 id="mock-submit-title">Are you sure you want to submit?</h2>
            <p>You have answered <strong>{answered} of {questions.length}</strong> questions.</p>
            {submitError && <p className="mock-submit-error" role="alert">{submitError}</p>}
            <div>
              <Button variant="light" disabled={isSubmitting} onClick={() => setConfirm(false)}>
                {isSubmitting ? <><span className="submit-spinner" /> Submitting...</> : "Keep reviewing"}
              </Button>
              {submitError
                ? <Button disabled={isSubmitting} onClick={submitConfirmed}>{isSubmitting ? <><span className="submit-spinner" /> Submitting...</> : "Retry Submission"}</Button>
                : <Button disabled={isSubmitting} onClick={submitConfirmed}>{isSubmitting ? <><span className="submit-spinner" /> Submitting...</> : <>Submit mock <Icon name="arrow" /></>}</Button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ResultView({ course, attemptId, result, attemptType, onReview, onBack }: { course: Course; attemptId: string; attemptType: "PAST_QUESTION" | "AI_PRACTICE"; result: { totalQuestions: number; correctAnswers: number; unanswered: number; percentage: number; timeUsed: number }; onReview: () => void; onBack: () => void }) {
  const wrong = result.totalQuestions - result.correctAnswers - result.unanswered;
  const attemptLabel = attemptType === "AI_PRACTICE" ? "AI Practice" : "Past Question";
  return <div className="result-page"><div className="result-celebrate"><span className={`attempt-type-badge ${attemptType === "AI_PRACTICE" ? "ai-practice" : "past-question"}`}>{attemptType === "AI_PRACTICE" ? "✦ " : ""}{attemptLabel}</span><span className="result-badge"><Icon name="check"/></span><div className="eyebrow">MOCK COMPLETE</div><h1>Nice work. Keep going.</h1><p>You finished your {course.code} {attemptLabel.toLowerCase()}. Here&apos;s how you did.</p></div><div className="result-card"><div className="result-course"><span className="course-icon course-icon-blue">{course.code[0]}</span><div><strong>{course.code}</strong><small>{course.title}</small></div><span className="result-date">Just now</span></div><div className="score-hero"><div className="score-circle"><strong>{result.percentage}%</strong><span>your score</span></div><div className="score-copy"><h2>{result.correctAnswers}/{result.totalQuestions}</h2><p>questions answered correctly</p><div className="score-message"><Icon name="spark"/> {result.percentage >= 80 ? "Excellent progress — you’re building real confidence." : "Good effort — review the answers and try again soon."}</div></div></div><div className="result-breakdown"><div><span className="green-dot"/><strong>{result.correctAnswers}</strong><small>Correct</small></div><div><span className="red-dot"/><strong>{wrong}</strong><small>Wrong</small></div><div><span className="gray-dot"/><strong>{result.unanswered}</strong><small>Unanswered</small></div><div><span className="blue-dot"/><strong>{Math.floor(result.timeUsed / 60)}m</strong><small>Time used</small></div></div><div className="result-actions"><Button onClick={onReview}>Review answers <Icon name="arrow"/></Button><Button variant="light" onClick={onBack}>Back to course</Button></div></div>{attemptType === "PAST_QUESTION" && <section className="result-ai-review"><div className="section-row"><div><h2>Review each answer</h2><p>Official answers are stored with your mock. Ask AI for an explanation without changing the answer key.</p></div></div><MockQuestionReview key={attemptId} attemptId={attemptId}/></section>}</div>;
}

function History({ onOpen }: { onOpen: (item: Attempt) => void }) { const [query, setQuery] = useState(""); const filtered = sampleAttempts.filter((a) => `${a.course.code} ${a.course.title}`.toLowerCase().includes(query.toLowerCase())); return <div><PageHeading eyebrow="YOUR PRACTICE JOURNEY" title="Mock history" text="Review every attempt and see how your confidence is building."/><div className="history-toolbar"><SearchField value={query} onChange={setQuery} placeholder="Search course history"/><button className="filter-button"><Icon name="filter"/> All courses <Icon name="chevron"/></button></div><div className="history-card"><div className="history-head"><span>Course</span><span>Date attempted</span><span>Result</span><span/></div>{filtered.map((item) => <button className="history-row" key={item.attempt.id} onClick={() => onOpen(item)}><span className="history-course"><i className={`course-icon-small ${item.course.code === "ECO231" ? "blue" : "purple"}`}>{item.course.code[0]}</i><span><strong>{item.course.code}</strong><small>{item.course.title}</small></span></span><span>{new Date(item.attempt.startedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</span><span className="history-result"><strong>{item.attempt.correctAnswers}/{item.attempt.totalQuestions}</strong><small>{item.attempt.percentage}% score</small></span><Icon name="arrow"/></button>)}</div></div>; }

function ordinal(n: number) { const s = ["th", "st", "nd", "rd"]; const v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

function getSeenLeaderboardEventIds(userId: string) {
  try {
    const stored = window.localStorage.getItem(`nounstudyhub_seen_leaderboard_events_${userId}`);
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed) ? parsed.filter((eventId): eventId is string => typeof eventId === "string") : [];
  } catch {
    return [];
  }
}

function rememberLeaderboardEvent(userId: string, eventId: string) {
  try {
    const eventIds = getSeenLeaderboardEventIds(userId);
    if (!eventIds.includes(eventId)) eventIds.push(eventId);
    window.localStorage.setItem(`nounstudyhub_seen_leaderboard_events_${userId}`, JSON.stringify(eventIds.slice(-500)));
  } catch (error) {
    console.error("Could not persist the dismissed leaderboard event.", error);
  }
}

function Leaderboard() {
  const router = useRouter();
  const period = useSyncExternalStore(subscribeToLeaderboardPeriod, getLeaderboardPeriodFromUrl, getServerLeaderboardPeriod);
  const [data, setData] = useState<LeaderboardData | null>(null);
  const [loadedPeriod, setLoadedPeriod] = useState<LeaderboardPeriod | null>(null);
  const [error, setError] = useState("");
  const loading = loadedPeriod !== period;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    requestJson<LeaderboardData>(`/api/leaderboard?period=${period}`, { cache: "no-store", signal: controller.signal })
      .then((result) => {
        if (active) {
          setData(result);
          setError("");
          setLoadedPeriod(period);
        }
      })
      .catch((requestError: Error) => {
        if (active && requestError.name !== "AbortError") {
          setError(requestError.message);
          setLoadedPeriod(period);
        }
      });
    return () => { active = false; controller.abort(); };
  }, [period]);

  function choosePeriod(nextPeriod: LeaderboardPeriod) {
    if (nextPeriod === period) return;
    setError("");
    updateLeaderboardPeriodUrl(nextPeriod, (href, options) => router.replace(href, options));
  }

  // Keep the five-shared-course minimum, 8/7/6/5 match tiers, and the 20-row display cap.
  const rows = (data?.rows ?? []).slice(0, 20);
  const me = data?.me;
  const isInTopTwenty = !!me && me.rank !== null && me.rank <= 20;
  const ownRow: LeaderboardRow | null = me ? {
    id: "current-student",
    rank: me.rank ?? 0,
    username: me.username,
    shared: me.shared,
    average: me.average,
    attempts: me.attempts,
  } : null;
  const displayRows = rows.filter((row) => !isInTopTwenty || row.rank !== me?.rank);
  if (isInTopTwenty && ownRow && me) displayRows.splice(Math.min(me.rank! - 1, displayRows.length), 0, ownRow);
  const rangeLabel = data?.range.label ?? "";

  return <div>
    <PageHeading eyebrow="LEARN TOGETHER" title="Your leaderboard" text="Compared with students who share your strongest course overlap."/>
    <div className="leaderboard-period-control grid grid-cols-2 w-full h-12 p-1 rounded-[14px] bg-[#f0f4f1] gap-1 mt-4" role="tablist" aria-label="Leaderboard period">
      {([["last30", "Last 30 days"], ["prev30", "Previous 30 days"]] as const).map(([value, label]) => <button
        key={value}
        data-period={value}
        type="button"
        role="tab"
        aria-selected={period === value}
        tabIndex={period === value ? 0 : -1}
        className={period === value
          ? "flex items-center justify-center h-full rounded-[10px] bg-white border border-[#dfe9e2] text-[#0f8d5d] font-semibold text-[13px] max-[350px]:text-[12px] shadow-xs transition whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#0f8d5d]"
          : "flex items-center justify-center h-full rounded-[10px] bg-transparent text-[#5b6b62] font-medium text-[13px] max-[350px]:text-[12px] hover:text-neutral-900 transition whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#0f8d5d]"}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const nextPeriod = value === "last30" ? "prev30" : "last30";
            choosePeriod(nextPeriod);
            document.querySelector<HTMLButtonElement>(`[data-period="${nextPeriod}"]`)?.focus();
          } else if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            const nextPeriod = event.key === "Home" ? "last30" : "prev30";
            choosePeriod(nextPeriod);
            document.querySelector<HTMLButtonElement>(`[data-period="${nextPeriod}"]`)?.focus();
          }
        }}
        onClick={() => choosePeriod(value)}
      ><span className="whitespace-nowrap">{label}</span></button>)}
    </div>
    <div className="leaderboard-period-range mt-3 flex items-center gap-1.5 text-[12px] text-[#5b6b62] whitespace-nowrap"><CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true"/><span className="whitespace-nowrap">{rangeLabel || "Loading date range…"}</span></div>
    {data?.forming && <div className="leaderboard-notice"><span><Icon name="spark"/></span><div><strong>Your leaderboard is still forming</strong><p>Take mocks in at least 5 courses to join a leaderboard ({data.me.courses} of 5 courses).</p></div></div>}
    <div className="leaderboard-layout"><div className={`leaderboard-card ${loading ? "leaderboard-loading" : ""}`} aria-busy={loading}>
      <div className="leaderboard-card-head"><div><h2>Top 20 students</h2><p>Based on your shared courses</p></div>{data && <span className="match-badge">{data.bestShared >= 5 ? `${data.bestShared} shared courses` : "Building group"}</span>}</div>
      {error && <div className="leaderboard-error" role="alert">{error}</div>}
      {displayRows.map((row) => <div className={row.id === "current-student" ? "leader-row you !bg-[#f0f8f2] !border !border-[#bfe3cd] !rounded-xl" : "leader-row"} key={row.id}>
        <span className={row.id === "current-student" ? "rank !text-[#0f8d5d] !font-bold" : "rank"}>{ordinal(row.rank)}</span>
        <span className={row.id === "current-student" ? "leader-avatar !bg-[#0f8d5d] !text-white" : "leader-avatar"}>{row.username[0]}</span>
        <span className="leader-name">
          <strong>{row.username}{row.id === "current-student" && <span className="ml-1.5 text-[#0f8d5d] font-semibold">· You</span>}</strong>
          {row.id === "current-student"
            ? <><small className="!text-[#5b6b62]">{row.shared === 8 ? "Strongest match" : row.shared === 7 ? "Very strong match" : row.shared === 6 ? "Strong match" : `${row.shared} shared courses`}</small><small>{row.attempts} mocks · {me?.courses ?? 0} courses</small></>
            : <small>{row.shared === 8 ? "Strongest match" : row.shared === 7 ? "Very strong match" : row.shared === 6 ? "Strong match" : `${row.shared} shared courses`}</small>}
        </span>
        <span className="leader-medal">{row.rank <= 3 ? "✦" : ""}</span>
      </div>)}
      {!loading && !error && !rows.length && data && <div className="admin-empty">No mocks in this period yet.</div>}
      {!loading && !data && !error && <div className="admin-empty">Loading leaderboard…</div>}
      {!isInTopTwenty && ownRow && me && me.rank !== null && <div className="leaderboard-separator my-3 text-center text-[#9aa59d] tracking-[.25em]" aria-label="Ranks in between">•••</div>}
      {!isInTopTwenty && ownRow && me && <div className="leader-row you pinned !bg-[#f0f8f2] !border !border-[#bfe3cd] !rounded-xl">
        <span className="rank !text-[#0f8d5d] !font-bold">{me.rank ? ordinal(me.rank) : "—"}</span>
        <span className="leader-avatar !bg-[#0f8d5d] !text-white">{me.username[0]}</span>
        <span className="leader-name"><strong>{me.username}<span className="ml-1.5 text-[#0f8d5d] font-semibold">· You</span></strong><small className="!text-[#5b6b62]">{me.rank ? me.shared === 8 ? "Strongest match" : me.shared === 7 ? "Very strong match" : me.shared === 6 ? "Strong match" : `${me.shared} shared courses` : "Not ranked yet"}</small></span>
        <span className={me.rankChange && me.rankChange > 0
          ? "leader-rank-change text-[#0f8d5d] font-semibold"
          : me.rankChange && me.rankChange < 0
            ? "leader-rank-change text-red-600 font-semibold"
            : "leader-rank-change"}>{me.rankChange ? `${me.rankChange > 0 ? "↑" : "↓"} ${Math.abs(me.rankChange)}` : ""}</span>
      </div>}
    </div><div className="leader-side"><div className="side-card"><div className="side-card-title"><strong>How it works</strong><Icon name="spark"/></div><div className="overlap-row"><b>8</b><span>Strongest match</span></div><div className="overlap-row"><b>7</b><span>Very strong match</span></div><div className="overlap-row"><b>6</b><span>Strong match</span></div><div className="overlap-row"><b>5</b><span>Minimum acceptable match</span></div><p className="small-note">Scores are used to calculate ranking, but never shown publicly. Students sharing fewer than 5 courses are not compared.</p></div></div></div>
  </div>;
}

function Profile({ user, onSave }: { user: User; onSave: (phone: string) => Promise<void> }) {
  const [phone, setPhone] = useState(user.phoneNumber ?? "");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setSaving(true);
    setError("");
    try { await onSave(phone); setSaved(true); }
    catch (saveError) { setSaved(false); setError(saveError instanceof Error ? saveError.message : "Could not save profile."); }
    finally { setSaving(false); }
  }
  return <div><PageHeading eyebrow="YOUR ACCOUNT" title="My profile" text="Keep your details up to date."/><div className="profile-layout"><div className="profile-card"><div className="profile-card-top"><span className="large-avatar">{user.username[0].toUpperCase()}</span><div><h2>{user.username}</h2><p>Student account</p></div><span className="active-status"><i/> Active</span></div><div className="profile-fields"><div><label>Username</label><strong>{user.username}</strong></div><div><label>Matriculation number</label><strong>{user.matriculationNumber}</strong></div><div><label>Date joined</label><strong>{new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })}</strong></div><div className="editable-field"><label htmlFor="phone">Phone number <small>Optional</small></label><input id="phone" value={phone} onChange={(event) => { setPhone(event.target.value); setSaved(false); }} placeholder="Add a phone number"/></div></div><div className="profile-save">{saved && <span className="form-success inline"><Icon name="check"/> Profile updated</span>}{error && <span className="form-error" role="alert">{error}</span>}<Button disabled={saving} onClick={save}>{saving ? "Saving…" : "Save changes"} <Icon name="check"/></Button></div></div><div className="profile-side"><div className="side-card green-side"><span className="float-icon green"><Icon name="lock"/></span><strong>Your data stays yours</strong><p>Your account details are used only to personalise your study experience.</p></div><div className="side-card"><div className="side-card-title"><strong>Account status</strong><span className="active-status"><i/> Active</span></div><p className="small-note">You have access to all student features on NounStudyHub.</p></div></div></div></div>;
}

function Contact() { return <div><PageHeading eyebrow="WE’RE HERE TO HELP" title="Contact us" text="Share a question, report a problem, or just say hello."/><div className="contact-card"><div className="contact-art"><span><Icon name="phone"/></span><div className="contact-orbit orbit-one"/><div className="contact-orbit orbit-two"/></div><div><div className="eyebrow">REACH OUT ANYTIME</div><h2>Let’s make your study space better.</h2><p>Found something that doesn’t work as expected, or have an idea to share? Our team is here to help you keep moving.</p><div className="contact-actions"><a className="email-button" href="mailto:nounstudyhub@gmail.com"><span>✉</span> Email us · nounstudyhub@gmail.com <Icon name="arrow"/></a><a className="whatsapp-button" href="https://wa.me/2347084868791" target="_blank" rel="noreferrer"><span>◉</span> WhatsApp us · +234-7084868791 <Icon name="arrow"/></a><a className="email-button" href="tel:+2347084868791"><span>☏</span> Call us · +234-7084868791 <Icon name="arrow"/></a></div><small className="contact-note">Email: nounstudyhub@gmail.com · WhatsApp &amp; calls: +234-7084868791. We typically reply within one business day.</small></div></div></div>; }
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="empty-state"><span><Icon name="search"/></span><h3>{title}</h3><p>{text}</p></div>; }

function GuestCourses({ courses, onLogin, onSignup, onOpenCourse, coursesLoading, coursesError }: { courses: Course[]; onLogin: () => void; onSignup: () => void; onOpenCourse: (course: Course) => void; coursesLoading: boolean; coursesError: string }) {
  return <div className="landing-page guest-courses">
    <nav className={`public-nav container ${landingHeroStyles.courseNav}`}><Logo/><div className="public-links"><Link href="/why-nounstudyhub">Why NounStudyHub</Link><Link href="/copyright">Copyright</Link><Link href="/contact">Contact us</Link></div><div className="nav-actions"><Button variant="ghost" onClick={onLogin}>Log in</Button><Button onClick={onSignup}>Create account <Icon name="arrow"/></Button></div></nav>
    <main className="container"><div className="guest-courses-banner"><div className="eyebrow">EXPLORE COURSES</div><h2>Browse every course on NounStudyHub.</h2><p>Preview the full library before you sign in. Sign up to start practising.</p></div><CourseLibrary courses={courses} onCourse={onOpenCourse} onMock={onSignup} favorites={[]} onFavorite={onSignup} loading={coursesLoading} error={coursesError}/></main>
  </div>;
}

export default function HomePage({
  initialAuthMode,
  redirectAfterAuth,
  initialUser,
  initialView,
  initialCourseQuery = "",
  initialCourseCode = "",
  initialCourseData = null,
  initialCourseError = "",
  initialAssistantCourseId = "",
  initialAiPracticeCourseId = "",
  initialAiPracticeTopic = "",
}: {
  initialAuthMode?: "login" | "signup";
  redirectAfterAuth?: string;
  initialUser?: User | null;
  initialView?: AppView;
  initialCourseQuery?: string;
  initialCourseCode?: string;
  initialCourseData?: StudentCourseOverview | null;
  initialCourseError?: string;
  initialAssistantCourseId?: string;
  initialAiPracticeCourseId?: string;
  initialAiPracticeTopic?: string;
} = {}) {
  const currentPathname = usePathname();
  const [assistantCourseId, setAssistantCourseId] = useState(initialAssistantCourseId);
  const [performancePracticeTarget, setPerformancePracticeTarget] = useState<{ courseId: string; topic: string } | null>(null);
  const [performanceUnitTarget, setPerformanceUnitTarget] = useState<{ courseId: string; moduleId: string; unitId: string } | null>(null);
  const [mockBankYear, setMockBankYear] = useState<number | null>(null);
  const [mockDurationMinutes, setMockDurationMinutes] = useState(20);
  const [mockEndsAt, setMockEndsAt] = useState("");
  const [mockFlaggedQuestionIds, setMockFlaggedQuestionIds] = useState<string[]>([]);
  const [appError, setAppError] = useState("");
  const [view, setView] = useState<AppView>(initialView ?? (initialUser ? "dashboard" : initialAuthMode ?? "landing")); const [authMode, setAuthMode] = useState<"login" | "signup">(initialAuthMode ?? "login"); const [user, setUser] = useState<User | null>(initialUser ?? null); const [courses, setCourses] = useState<Course[]>([]); const [coursesLoading, setCoursesLoading] = useState(true); const [coursesError, setCoursesError] = useState(""); const [favorites, setFavorites] = useState<Course[]>([]); const [selectedCourse, setSelectedCourse] = useState<Course>(initialCourseData?.course ?? sampleCourses[0]); const [mockQuestions, setMockQuestions] = useState<MockQuestion[]>([]); const [mockAttemptId, setMockAttemptId] = useState("demo"); const [mockAttemptType, setMockAttemptType] = useState<"PAST_QUESTION" | "AI_PRACTICE">("PAST_QUESTION");   const [mockResult, setMockResult] = useState<{ totalQuestions: number; correctAnswers: number; unanswered: number; percentage: number; timeUsed: number } | null>(null); const [leaderboardEvents, setLeaderboardEvents] = useState<LeaderboardEventItem[]>([]); const [loading, setLoading] = useState(false);
  useEffect(() => {
    const currentView = getStudentViewFromLocation(
      window.location.pathname,
      new URLSearchParams(window.location.search).get("view"),
    );
    if (currentView === view) return;

    const destination = getStudentViewHref(view);
    if (!destination) return;

    const url = new URL(destination, window.location.origin);
    if (url.pathname !== window.location.pathname || url.search !== window.location.search) {
      window.history.pushState(window.history.state, "", `${url.pathname}${url.search}`);
    }
  }, [view]);
  useEffect(() => {
    const syncViewFromLocation = () => {
      const currentView = getStudentViewFromLocation(
        window.location.pathname,
        new URLSearchParams(window.location.search).get("view"),
      );
      if (currentView) setView(currentView);
    };

    window.addEventListener("popstate", syncViewFromLocation);
    return () => window.removeEventListener("popstate", syncViewFromLocation);
  }, []);
  const clearPerformanceUnitTarget = useCallback(() => setPerformanceUnitTarget(null), []);
  const checkLeaderboardProgress = useCallback(async () => {
    return requestJson<LeaderboardProgress>("/api/leaderboard/progress", { cache: "no-store" });
  }, []);
  const dismissLeaderboardEvent = useCallback(async (eventId: string, navigate = false) => {
    const userId = user?.id;
    setLeaderboardEvents((current) => current.filter((event) => event.eventId !== eventId));
    if (userId) rememberLeaderboardEvent(userId, eventId);
    if (navigate) {
      const url = new URL(window.location.href);
      url.pathname = "/dashboard/leaderboard";
      window.history.pushState(window.history.state, "", url);
      setView("leaderboard");
    }
    try {
      await requestJson("/api/leaderboard/progress", {
        method: "POST",
        body: JSON.stringify({ eventId }),
      });
    } catch (dismissError) {
      setAppError(dismissError instanceof Error ? dismissError.message : "Could not dismiss leaderboard update.");
    }
  }, [user?.id]);
  useEffect(() => {
    requestJson<{ courses: Course[] }>("/api/courses")
      .then((data) => {
        const loadedCourses = Array.isArray(data.courses) ? data.courses : [];
        setCourses(loadedCourses);
        setFavorites((current) => current.length ? current : loadedCourses.filter((course) => course.favorite));
        if (initialCourseCode && !initialCourseError) {
          const course = loadedCourses.find((item) =>
            item.code.toLowerCase() === initialCourseCode.toLowerCase() || item.id === initialCourseCode,
          );
          if (course) {
            setSelectedCourse(course);
            setView("course");
          } else {
            setAppError(`Could not find course "${initialCourseCode}".`);
          }
        }
      })
      .catch((error: Error) => setCoursesError(error.message))
      .finally(() => setCoursesLoading(false));
  }, [initialCourseCode, initialCourseError]);
  useEffect(() => {
    if (!user) return;
    requestJson<{ courses: Course[] }>("/api/courses")
      .then((data) => setFavorites(data.courses.filter((course) => course.favorite)))
      .catch(() => undefined);
  }, [user]);
  useEffect(() => {
    window.dispatchEvent(new Event("student-view-change"));
  }, [view]);
  useEffect(() => {
    if (view !== "dashboard" || user?.role !== "student") return;
    let active = true;
    checkLeaderboardProgress()
      .then((progress) => {
        if (active) {
          const seenEvents = new Set(getSeenLeaderboardEventIds(user.id));
          setLeaderboardEvents(progress.events.filter((event) => !seenEvents.has(event.eventId)));
        }
      })
      .catch((error: unknown) => {
        if (active) setAppError(error instanceof Error ? error.message : "Could not check your leaderboard progress.");
      });
    return () => { active = false; };
  }, [checkLeaderboardProgress, user?.id, user?.role, view]);
  async function selectStudentNotification(notification: NotificationItem) {
    if (notification.type === "leaderboard_event") {
      const url = new URL(window.location.href);
      url.pathname = "/dashboard/leaderboard";
      window.history.pushState(window.history.state, "", url);
      setView("leaderboard");
      return;
    }
    if (notification.type === "request_declined") {
      setView("requests");
      return;
    }
    if (notification.type === "flag_reviewed") {
      setView("history");
      return;
    }
    const courseId = typeof notification.meta?.courseId === "string" ? notification.meta.courseId : "";
    const courseCode = typeof notification.meta?.courseCode === "string" ? notification.meta.courseCode.toLowerCase() : "";
    let course = courses.find((item) =>
      (courseId && item.id === courseId) || (courseCode && item.code.toLowerCase() === courseCode),
    );
    if (!course && (courseId || courseCode)) {
      try {
        const data = await requestJson<{ courses: Course[] }>("/api/courses", { cache: "no-store" });
        setCourses(data.courses);
        course = data.courses.find((item) =>
          (courseId && item.id === courseId) || (courseCode && item.code.toLowerCase() === courseCode),
        );
      } catch (error) {
        setAppError(error instanceof Error ? error.message : "Could not load the course.");
      }
    }
    if (course) {
      openCourse(course);
      return;
    }
    if (notification.type === "course_added" || notification.type === "request_approved") setView("courses");
  }
  function goAuth(mode: "login" | "signup") { window.location.assign(mode === "login" ? "/login" : "/signup"); }
  function openCourse(course: Course) { setSelectedCourse(course); setView("course"); if (!course.id.startsWith("sample-")) requestJson(`/api/courses/${course.id}/view`, { method: "POST" }).catch(() => undefined); }
  function startSetup(course: Course, year: number | null = null, availableQuestions = course.questionCount) { setSelectedCourse({ ...course, questionCount: availableQuestions }); setMockBankYear(year); setAppError(""); setView("setup"); }
  async function startMock(count: number, minutes: number, questionType: "MCQ" | "FBQ" | "MIXED") {
    setMockAttemptType("PAST_QUESTION");
    setMockDurationMinutes(minutes);
    setLoading(true);
    setAppError("");

    try {
      const data = await requestJson<{ attemptId: string; endsAt?: string | null; questions: MockQuestion[]; flaggedQuestionIds?: string[] }>(
        "/api/mock/start",
        {
          method: "POST",
          body: JSON.stringify({
            courseId: selectedCourse.id,
            questionCount: count,
            timeLimit: minutes,
            year: mockBankYear,
            questionType,
          }),
        },
      );

      setMockAttemptId(data.attemptId);
      setMockEndsAt(data.endsAt ?? new Date(Date.now() + minutes * 60_000).toISOString());
      setMockQuestions(data.questions);
      setMockFlaggedQuestionIds(data.flaggedQuestionIds ?? []);
      setView("mock");
    } catch {
      const total = Math.max(1, Math.floor(count));
      const questions: MockQuestion[] = Array.from({ length: total }, (_, i) => ({
        id: `demo-q-${i}`,
        position: i,
        questionType: "MCQ",
        question: [
          "What is economics?",
          "Which concept describes the next best alternative forgone?",
          "What does a demand curve show?",
          "Which is a factor of production?",
          "What is market equilibrium?",
        ][i % 5],
        options: {
          A: ["Study of money", "Scarcity", "The cost of production", "Land", "When supply is zero"][i % 5],
          B: [
            "Study of human behaviour and scarce resources",
            "Opportunity cost",
            "The relationship between price and quantity demanded",
            "Capital",
            "When demand equals supply",
          ][i % 5],
          C: ["Study of accounting", "Profit", "The cost of a product", "Currency", "When price is highest"][i % 5],
          D: ["Study of business", "Revenue", "The income of consumers", "Demand", "When demand is zero"][i % 5],
        },
      }));

      setMockAttemptId("demo");
      setMockQuestions(questions);
      setMockFlaggedQuestionIds([]);
      setView("mock");
    } finally {
      setLoading(false);
    }
  }
  const submitMock = async (answers: Record<string, string>, timeUsed: number) => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45_000);
    try {
      const data = await requestJson<{ result: { totalQuestions: number; correctAnswers: number; unanswered: number; percentage: number; timeUsed: number } }>("/api/mock/submit", {
        method: "POST",
        signal: controller.signal,
        body: JSON.stringify({
          attemptId: mockAttemptId,
          answers: Object.entries(answers)
            .filter(([, selectedOption]) => selectedOption.trim())
            .map(([questionId, selectedOption]) => ({ questionId, selectedOption })),
          timeUsed,
        }),
      });
      setMockResult(data.result);
      setView("result");
      if (user?.role === "student") {
        checkLeaderboardProgress()
          .then((progress) => setLeaderboardEvents(progress.events))
          .catch((error: unknown) => setAppError(error instanceof Error ? error.message : "Could not check your leaderboard progress."));
      }
    } finally {
      window.clearTimeout(timeoutId);
    }
  };
  function openAttemptResult(item: Attempt) { setSelectedCourse(item.course); setMockAttemptType(item.attempt.type ?? "PAST_QUESTION"); setMockResult({ totalQuestions: item.attempt.totalQuestions, correctAnswers: item.attempt.correctAnswers, unanswered: item.attempt.unanswered ?? Math.max(0, item.attempt.totalQuestions - item.attempt.correctAnswers), percentage: item.attempt.percentage, timeUsed: item.attempt.timeUsed }); setMockAttemptId(item.attempt.id); setView("result"); }
  async function logout() { await requestJson("/api/auth/logout", { method: "POST" }).catch(() => undefined); setUser(null); setFavorites([]); setView("landing"); }
  async function deleteAccount() { await requestJson("/api/profile", { method: "DELETE" }); setUser(null); setFavorites([]); setCourses([]); setView("landing"); }
  async function toggleFavorite(course: Course): Promise<boolean> {
    const wasSaved = favorites.some((item) => item.id === course.id);
    const shouldSave = !wasSaved;
    setFavorites((current) => shouldSave
      ? current.some((item) => item.id === course.id) ? current : [...current, course]
      : current.filter((item) => item.id !== course.id));
    try {
      const result = await requestJson<{ favorite: boolean }>(`/api/courses/${course.id}/favorite`, { method: "POST", body: JSON.stringify({ favorite: shouldSave }) });
      setFavorites((current) => result.favorite ? current.some((item) => item.id === course.id) ? current : [...current, course] : current.filter((item) => item.id !== course.id));
      return true;
    } catch {
      setFavorites((current) => wasSaved
        ? current.some((item) => item.id === course.id) ? current : [...current, course]
        : current.filter((item) => item.id !== course.id));
      return false;
    }
  }
  async function toggleCourseFavorite(course: Course, restoreIndex?: number): Promise<boolean> {
    const wasSaved = favorites.some((item) => item.id === course.id);
    const shouldSave = !wasSaved;
    const addCourse = (current: Course[]) => {
      if (current.some((item) => item.id === course.id)) return current;
      const next = [...current];
      next.splice(Math.max(0, Math.min(restoreIndex ?? next.length, next.length)), 0, course);
      return next;
    };
    setFavorites((current) => shouldSave
      ? addCourse(current)
      : current.filter((item) => item.id !== course.id));
    try {
      const result = await requestJson<{ favorite: boolean }>(`/api/courses/${course.id}/favorite`, { method: "POST", body: JSON.stringify({ favorite: shouldSave }) });
      setFavorites((current) => result.favorite
        ? addCourse(current)
        : current.filter((item) => item.id !== course.id));
      return true;
    } catch (error) {
      setFavorites((current) => wasSaved
        ? current.some((item) => item.id === course.id) ? current : [...current, course]
        : current.filter((item) => item.id !== course.id));
      setAppError(error instanceof Error ? error.message : "Could not update saved course.");
      return false;
    }
  }
  async function retryCourses() {
    setCoursesLoading(true);
    setCoursesError("");
    try {
      const data = await requestJson<{ courses: Course[] }>("/api/courses", { cache: "no-store" });
      const loadedCourses = Array.isArray(data.courses) ? data.courses : [];
      setCourses(loadedCourses);
      setFavorites(loadedCourses.filter((course) => course.favorite));
    } catch (error) {
      setCoursesError(error instanceof Error ? error.message : "Courses could not be loaded.");
    } finally {
      setCoursesLoading(false);
    }
  }
  function onAuthSuccess(nextUser: User) {
    setUser(nextUser);
    setFavorites([]);
    setView("dashboard");
    window.location.assign(getSafeStudentRedirect(redirectAfterAuth) ?? "/dashboard");
  }
  if (!user && (view === "login" || view === "signup")) return <AuthScreen mode={authMode} setMode={setAuthMode} onSuccess={onAuthSuccess} onBackHome={() => { setView("landing"); if (initialAuthMode) window.history.replaceState(null, "", "/"); }}/>;
  if (!user && view === "courses") return <GuestCourses courses={courses} onLogin={() => goAuth("login")} onSignup={() => goAuth("signup")} onOpenCourse={(course) => { setSelectedCourse(course); goAuth("signup"); }} coursesLoading={coursesLoading} coursesError={coursesError}/ >;
  if (!user) return <Landing />;
  const aiCourses: AiCourse[] = courses.map(({ id, code, title }) => ({
    id,
    code,
    title,
    favorite: favorites.some((favorite) => favorite.id === id),
  }));
  const body = view === "dashboard" ? <Dashboard user={user} onView={setView} onCourse={openCourse} onMock={(course) => startSetup(course)} onViewAll={() => setView("courses")} courses={courses} favorites={favorites} renderDatabase onAttempt={openAttemptResult}/>
    : view === "courses" ? <StudentCourseLibrary courses={courses} favorites={favorites} onCourse={openCourse} onMock={startSetup} onFavorite={toggleFavorite} loading={coursesLoading} error={coursesError} initialQuery={initialCourseQuery} onRetry={retryCourses}/>
    : view === "saved" ? <SavedCourses
        favorites={favorites}
        onCourse={openCourse}
        onMock={startSetup}
        onFavorite={toggleCourseFavorite}
        onBrowse={() => setView("courses")}
        loading={coursesLoading}
        error={coursesError}
        onRetry={retryCourses}
      />
    : view === "course" ? <StudentCourseContent key={selectedCourse.id} course={selectedCourse} initialData={initialCourseData} initialError={initialCourseError} initialUnit={performanceUnitTarget?.courseId === selectedCourse.id ? performanceUnitTarget : null} onInitialUnitOpened={clearPerformanceUnitTarget} onMock={(year, count) => startSetup(selectedCourse, year ?? null, count ?? selectedCourse.questionCount)} isSaved={initialCourseData ? initialCourseData.course.favorite : favorites.some((favorite) => favorite.id === selectedCourse.id)} onToggleSave={toggleCourseFavorite}/>
    : view === "setup" ? <MockSetup course={selectedCourse} onBack={() => setView("course")} onStart={startMock}/>
    : view === "mock" ? (mockQuestions.length ? <MockSession
        variant="past"
        course={selectedCourse}
        questions={mockQuestions}
        attemptId={mockAttemptId}
        durationMinutes={mockDurationMinutes}
        endsAt={mockEndsAt || new Date(Date.now() + mockDurationMinutes * 60_000).toISOString()}
        initialFlaggedQuestionIds={mockFlaggedQuestionIds}
        saveAnswer={async (questionId, answer, position) => {
          await requestJson("/api/mock/answer", {
            method: "POST",
            body: JSON.stringify({ attemptId: mockAttemptId, questionId, answer, position }),
          });
        }}
        reportQuestion={async (questionId, reportReason, note) => {
          await requestJson("/api/mock/flag", {
            method: "POST",
            body: JSON.stringify({ questionId, courseId: selectedCourse.id, userId: user.id, reason: reportReason, note }),
          });
          setMockFlaggedQuestionIds((currentIds) => currentIds.includes(questionId) ? currentIds : [...currentIds, questionId]);
        }}
        submitMock={submitMock}
        onLeave={() => setView("course")}
      /> : <EmptyState title="No questions available" text="This mock could not be started because there are no questions to load."/>)
    : view === "result" && mockResult ? <ResultView course={selectedCourse} attemptId={mockAttemptId} attemptType={mockAttemptType} result={mockResult} onReview={() => setView("review")} onBack={() => setView(mockAttemptType === "AI_PRACTICE" ? "ai-practice" : "course")}/>
    : view === "review" ? <ReviewView key={mockAttemptId} course={selectedCourse} attemptId={mockAttemptId} onBack={() => setView("result")} onRetake={() => setView("setup")}/>
    : view === "ai-chat" ? <AiStudyAssistant courses={aiCourses} initialCourseId={assistantCourseId} coursesLoading={coursesLoading} coursesError={coursesError}/>
    : view === "performance" ? <PerformanceDashboard
      onPracticeTopic={(courseId, topic) => { setPerformancePracticeTarget({ courseId, topic }); setView("ai-practice"); }}
      onReadUnit={(courseId, moduleId, unitId) => {
        const course = courses.find((item) => item.id === courseId);
        if (course) {
          setSelectedCourse(course);
          setPerformanceUnitTarget({ courseId, moduleId, unitId });
          setView("course");
        }
      }}
    />
    : view === "ai-practice" ? <AiPracticePanel courses={aiCourses} initialCourseId={performancePracticeTarget?.courseId ?? initialAiPracticeCourseId} initialTopic={performancePracticeTarget?.topic ?? initialAiPracticeTopic} onSubmitted={(attemptId, result, courseId) => { setMockAttemptId(attemptId); setMockAttemptType("AI_PRACTICE"); setMockResult(result); const course = courses.find((item) => item.id === courseId); if (course) setSelectedCourse(course); }} onOpenReview={() => setView("review")}/>
    : view === "history" ? <StudentHistory onOpen={openAttemptResult}/>
    : view === "requests" ? <StudentRequests />
    : view === "leaderboard" ? <Leaderboard/>
    : view === "study-materials" ? <StudentStudyMaterialsPanel compactTop/>
    : view === "gpa-calculator" ? <GpaCalculator courses={courses}/>
    : view === "profile" ? <StudentProfile user={{ username: user.username, matriculationNumber: user.matriculationNumber, phoneNumber: user.phoneNumber, email: user.email, emailVerified: user.emailVerified, createdAt: user.createdAt, isActive: user.isActive }} onSave={async (phone) => { const data = await requestJson<{ user: Pick<User, "username" | "matriculationNumber" | "phoneNumber" | "email" | "emailVerified" | "isActive" | "createdAt"> }>("/api/profile", { method: "PATCH", body: JSON.stringify({ phoneNumber: phone }) }); setUser((current) => current ? { ...current, ...data.user } : current); }} onDelete={deleteAccount} onViewActivity={() => setView("history")}/>
    : <Contact/>;
  return <>
    <AppShell user={user} view={view} setView={(nextView) => { if (nextView === "ai-chat") setAssistantCourseId(""); setAppError(""); setView(nextView); }} onLogout={logout} onNotificationSelect={selectStudentNotification}>{appError && <div className="portal-error" role="alert">{appError}<button aria-label="Dismiss error" onClick={() => setAppError("")}>×</button></div>}{loading ? <div className="loading-state"><span className="loader"/> Preparing your mock…</div> : body}</AppShell>
    {view !== "leaderboard" && currentPathname !== "/dashboard/leaderboard" && currentPathname !== "/leaderboard" && view !== "ai-chat" && leaderboardEvents[0] && <LeaderboardRankPopup
      event={leaderboardEvents[0]}
      onClose={() => void dismissLeaderboardEvent(leaderboardEvents[0].eventId)}
      onViewLeaderboard={() => void dismissLeaderboardEvent(leaderboardEvents[0].eventId, true)}
    />}
  </>;
}
