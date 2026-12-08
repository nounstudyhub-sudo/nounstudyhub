'use client';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import AdminContentManager from "../../admin-content-manager";
import csvPrompt from "../../question-csv-prompt";
import { ExitIcon, NotificationCenter, type NotificationItem } from "../../../student-data-views";
import { getImportErrorMessage } from "@/lib/question-csv";
import FlaggedQuestionManager from "../../flagged-question-manager";
import StudyMaterialsOverview, { StudyMaterialsManager } from "../../study-materials-manager";
import { BookOpen, CalendarDays, CheckCircle2, ChevronRight, ClipboardCheck, FilePlus2, Flag, ListChecks, Plus, Sparkles, Users } from "lucide-react";
import { useAdminProfile } from "../../admin-role-context";
import { formatOrdinalRank } from "@/lib/leaderboard-rank";
import type { LeaderboardPeriod } from "@/lib/leaderboard-period";
import { getLeaderboardPeriodFromUrl, getServerLeaderboardPeriod, subscribeToLeaderboardPeriod, updateLeaderboardPeriodUrl } from "@/lib/leaderboard-period-client";

type AdminStats = { users: number; courses: number; questions: number; attempts: number; pending: number; flaggedPending: number; flaggedAiAudit: number; flaggedStudentReport: number };
type FlaggedQuestionCounts = { pendingCount: number; dismissedCount: number; deletedCount: number };
type AdminCourse = { id: string; code: string; title: string; description: string; questionCount: number; materialPdfUrl?: string; summaryPdfUrl?: string };
type AdminRequest = { request: { id: string; requestText: string; courseCode?: string | null; courseTitle?: string | null; status: string; createdAt: string; userId: string }; user: { username: string } };
type AdminUser = { username: string; email: string | null; matriculationNumber: string; phoneNumber: string | null; createdAt: string; isActive: boolean };
type AdminLeaderboardRow = { username: string; average: number; attempts: number };
type AdminLeaderboardResponse = { leaderboard: AdminLeaderboardRow[]; range?: { label: string } };
type AdminSectionData = { users?: AdminUser[]; leaderboard?: AdminLeaderboardRow[]; requests?: AdminRequest[]; warnings?: string[] };
const adminNav = [{ key: "overview", label: "Dashboard", icon: "▦" }, { key: "users", label: "Users", icon: "◯" }, { key: "leaderboard", label: "Leaderboard", icon: "↗" }, { key: "courses", label: "Courses", icon: "▤" }, { key: "summaries", label: "Summaries", icon: "✦" }, { key: "questions", label: "Questions", icon: "≡" }, { key: "study-materials", label: "Study materials", icon: "▣" }, { key: "flagged-questions", label: "Flagged Questions", icon: "⚑" }, { key: "requests", label: "Requested Courses", icon: "＋" }];
async function adminFetch(url: string, options?: RequestInit) {
  const response = await fetch(url, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) },
  });
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) throw new Error("The server returned an unexpected response. Please try again.");
  const data = await response.json();
  if (!response.ok) {
    console.error(`[admin-api] ${url} returned ${response.status}: ${data.error || "Request failed."}`);
  }
  if (response.status === 401) throw new Error("UNAUTHORIZED");
  if (response.status === 403) throw new Error("FORBIDDEN");
  return { ok: response.ok, status: response.status, data };
}

function isAdminAuthorizationError(error: unknown) {
  return error instanceof Error && (error.message === "UNAUTHORIZED" || error.message === "FORBIDDEN");
}

export default function AdminDashboardPage({ initialSection = "overview", studyMaterialCourseId }: { initialSection?: string; studyMaterialCourseId?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestIdToFocus = searchParams.get("requestId");
  const { profile: adminProfile, displayName: adminLabel } = useAdminProfile();
  const visibleAdminNav = adminProfile.role === "super_admin"
    ? adminNav
    : adminNav.filter((item) => item.key !== "users" && item.key !== "leaderboard");
  const [section, setSection] = useState(initialSection);
  const [sidebarState, setSidebarState] = useState({ pathname, open: false });
  const sidebarOpen = sidebarState.pathname === pathname && sidebarState.open;
  const setSidebarOpen = (open: boolean) => setSidebarState({ pathname, open });
  const [stats, setStats] = useState<AdminStats>({ users: 0, courses: 0, questions: 0, attempts: 0, pending: 0, flaggedPending: 0, flaggedAiAudit: 0, flaggedStudentReport: 0 });
  const [courses, setCourses] = useState<AdminCourse[]>([]);
  const [requests, setRequests] = useState<AdminRequest[]>([]);
  const [recentUsers, setRecentUsers] = useState<{ username: string; matriculationNumber: string; createdAt: string }[]>([]);
  const [toast, setToast] = useState<{ message: string; type: "error" | "success" } | null>(null);
  const [courseForm, setCourseForm] = useState({ code: "", title: "", description: "" });
  const [importForm, setImportForm] = useState({ courseId: "", year: "2026", csv: "" });
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(initialSection === "users");
  const [usersLoadError, setUsersLoadError] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [leaderboard, setLeaderboard] = useState<AdminLeaderboardRow[]>([]);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState("");

  useEffect(() => {
    document.body.style.overflow = "";
    document.body.style.position = "";
    return () => {
      document.body.style.overflow = "";
      document.body.style.position = "";
    };
  }, [pathname]);

  const handleRequestError = useCallback((error: unknown, fallback: string) => {
    if (isAdminAuthorizationError(error)) {
      router.replace("/admin/login");
      return;
    }
    setToast({ message: error instanceof Error ? error.message : fallback, type: "error" });
    window.setTimeout(() => setToast(null), 3200);
  }, [router]);
  const changeSection = (nextSection: string) => {
    setUsersLoading(nextSection === "users");
    if (nextSection === "users") setUsersLoadError("");
    setSection(nextSection);
  };
  const load = useCallback(async () => {
    setDashboardLoading(true);
    setDashboardError("");
    try {
      const res = await adminFetch("/api/admin/dashboard");
      if (!res.ok) throw new Error(res.data.error || "Could not load dashboard data.");
      setStats(res.data.stats);
      setRecentUsers(res.data.recentUsers);
      setRequests(res.data.requests);
      const cr = await adminFetch("/api/admin/courses");
      if (!cr.ok) throw new Error(cr.data.error || "Could not load courses.");
      setCourses(cr.data.courses);
    } catch (error) {
      setDashboardError(error instanceof Error ? error.message : "Could not load dashboard data.");
      throw error;
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      load().catch((error) => {
        if (active) handleRequestError(error, "Could not load dashboard data.");
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [handleRequestError, load]);

  useEffect(() => {
    let active = true;
    const refreshDashboard = () => {
      adminFetch("/api/admin/dashboard")
        .then((res) => {
          if (!res.ok) throw new Error(res.data.error || "Could not refresh dashboard data.");
          if (active) {
            setStats(res.data.stats);
            setDashboardError("");
          }
        })
        .catch((error) => {
          if (active) {
            setDashboardError(error instanceof Error ? error.message : "Could not refresh dashboard data.");
            handleRequestError(error, "Could not refresh dashboard data.");
          }
        });
    };
    refreshDashboard();
    const interval = window.setInterval(() => {
      refreshDashboard();
    }, 10000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [handleRequestError]);

  useEffect(() => {
    if (!requestIdToFocus || section !== "requests" || !requests.length) return;
    const timer = window.setTimeout(() => {
      const requestElement = document.getElementById(`admin-request-${requestIdToFocus}`);
      requestElement?.scrollIntoView({ behavior: "smooth", block: "center" });
      requestElement?.classList.add("admin-notification-focus");
      window.setTimeout(() => requestElement?.classList.remove("admin-notification-focus"), 2400);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [requestIdToFocus, requests, section]);

  useEffect(() => {
    let active = true;
    const loadSection = (url: string, onSuccess: (data: AdminSectionData) => void, fallback: string) => {
      adminFetch(url)
        .then((res) => {
          if (!res.ok) throw new Error(res.data.error || fallback);
          if (active) {
            onSuccess(res.data);
            if (res.data.warnings?.length) {
              handleRequestError(new Error(res.data.warnings.join(" ")), fallback);
            }
          }
        })
        .catch((error) => {
          if (active) handleRequestError(error, fallback);
        });
    };

    if (adminProfile.role === "super_admin" && section === "users") {
      adminFetch("/api/admin/users")
        .then((res) => {
          if (!res.ok) throw new Error(res.data.error || "Could not load student accounts.");
          if (active) {
            setUsers(Array.isArray(res.data.users) ? res.data.users : []);
            setUsersLoadError("");
          }
        })
        .catch((error) => {
          if (active) {
            setUsers([]);
            setUsersLoadError(error instanceof Error ? error.message : "Could not load student accounts.");
            handleRequestError(error, "Could not load student accounts.");
          }
        })
        .finally(() => {
          if (active) setUsersLoading(false);
        });
    }
    if (adminProfile.role === "super_admin" && section === "leaderboard") {
      loadSection("/api/admin/leaderboard", (data) => setLeaderboard(data.leaderboard || []), "Could not load leaderboard.");
    }
    if (section === "requests") {
      loadSection("/api/admin/requests", (data) => setRequests(data.requests || []), "Could not load requests.");
    }

    return () => { active = false; };
  }, [adminProfile.role, handleRequestError, section]);
  const pageTitle = useMemo(() => section === "study-material-detail"
    ? "Study materials"
    : section === "flagged-questions"
      ? "Flagged questions"
      : adminNav.find((item) => item.key === section)?.label || "Dashboard", [section]);
  const updateFlaggedCounts = useCallback(({ pendingCount }: FlaggedQuestionCounts) => {
    setStats((current) => current.flaggedPending === pendingCount ? current : { ...current, flaggedPending: pendingCount });
  }, []);
  const notify = useCallback((message: string) => {
    setToast({ message, type: "success" });
    window.setTimeout(() => setToast(null), 3200);
  }, []);
  async function createCourse() {
    try {
      const res = await adminFetch("/api/admin/courses", { method: "POST", body: JSON.stringify(courseForm) });
      if (!res.ok) throw new Error(res.data.error || "Could not create course.");
      setCourseForm({ code: "", title: "", description: "" });
      notify("Course created successfully.");
      load().catch((error) => handleRequestError(error, "Course created, but dashboard data could not be refreshed."));
    } catch (error) { handleRequestError(error, "Could not create course."); }
  }
  async function importCsv() {
    try {
      const res = await adminFetch("/api/admin/import", { method: "POST", body: JSON.stringify(importForm) });
      if (!res.ok) {
        setImportErrors(Array.isArray(res.data.errors) ? res.data.errors : []);
        throw new Error(getImportErrorMessage(res.data, "Question import failed."));
      }
      setImportErrors([]);
      setImportForm((current) => ({ ...current, csv: "" }));
      notify(`${res.data.imported} questions imported successfully${res.data.invalid ? ` · ${res.data.invalid} invalid rows skipped: ${(res.data.errors ?? []).join(" ")}` : ""}.`);
      load().catch((error) => handleRequestError(error, "Questions imported, but dashboard data could not be refreshed."));
    } catch (error) { handleRequestError(error, "Question import failed."); }
  }
  async function updateRequest(id: string, status: string) {
    try {
      const res = await adminFetch("/api/admin/requests", { method: "PATCH", body: JSON.stringify({ id, status }) });
      if (!res.ok) throw new Error(res.data.error || `Could not ${status.toLowerCase()} request.`);
      setRequests((current) => current.map((item) => item.request.id === id && res.data.request ? { ...item, request: { ...item.request, ...res.data.request } } : item));
      notify(`Request ${status.toLowerCase()}.`);
      load().catch((error) => handleRequestError(error, `Request ${status.toLowerCase()}, but dashboard data could not be refreshed.`));
    } catch (error) { handleRequestError(error, `Could not ${status.toLowerCase()} request.`); }
  }
  async function selectNotification(notification: NotificationItem) {
    if (notification.link?.startsWith("/") && !notification.link.startsWith("//")) {
      router.push(notification.link);
    }
  }
  async function logout() {
    try {
      const result = await adminFetch("/api/admin/logout", { method: "POST" });
      if (!result.ok) throw new Error("Could not sign out. Please try again.");
      router.replace("/admin/login");
      router.refresh();
    } catch (error) {
      handleRequestError(error, "Could not sign out. Please try again.");
    }
  }
  return <div className="admin-shell">
    <aside className={`admin-sidebar ${sidebarOpen ? "open" : ""}`}>
      <div className="admin-brand"><span className="brand-mark">N</span><div><strong>NounStudyHub</strong><small>Admin console</small></div><button className="admin-sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu">×</button></div>
      <div className="admin-side-label">WORKSPACE</div>
      {visibleAdminNav.map((item) => <button key={item.key} className={section === item.key || (section === "study-material-detail" && item.key === "study-materials") ? "active" : ""} onClick={() => { changeSection(item.key); setSidebarOpen(false); const paths: Record<string, string> = { overview: "/admin/dashboard", users: "/admin/users", courses: "/admin/courses", summaries: "/admin/summaries", questions: "/admin/questions", "study-materials": "/admin/study-materials", "flagged-questions": "/admin/flagged-questions", requests: "/admin/requested-courses" }; if (paths[item.key]) router.push(paths[item.key]); }}><span>{item.key === "study-materials" ? <BookOpen size={16} aria-hidden="true"/> : item.icon}</span>{item.label}{item.key === "requests" && stats.pending > 0 && <b>{stats.pending}</b>}{item.key === "flagged-questions" && stats.flaggedPending > 0 && <b>{stats.flaggedPending}</b>}</button>)}
      <div className="admin-sidebar-bottom"><button onClick={() => notify("Settings are coming soon.")}><span>⚙</span>Settings</button><button onClick={logout}><span>↗</span>Log out</button></div>
    </aside>
    <main className="admin-main">
      <header className={`admin-header ${section === "flagged-questions" ? "flagged-admin-header" : ""}${section === "overview" ? " dashboard-admin-header" : ""}${section === "questions" ? " questions-admin-header" : ""}`}><button className="admin-menu-button" onClick={() => { setSidebarOpen(true); window.dispatchEvent(new Event("admin-sidebar-open")); }} aria-label="Open menu">☰</button>{section === "flagged-questions" ? <div className="flagged-admin-header-title"><span className="admin-breadcrumb">ADMIN / {pageTitle.toUpperCase()}</span><h1>{pageTitle}</h1></div> : section === "overview" ? <div className="dashboard-admin-title"><span className="admin-breadcrumb">ADMIN / {pageTitle.toUpperCase()}</span><h1>{pageTitle}</h1></div> : section === "questions" ? <div className="questions-admin-title"><span className="admin-breadcrumb">ADMIN / {pageTitle.toUpperCase()}</span><h1>{pageTitle}</h1></div> : <div><span className="admin-breadcrumb">ADMIN / {pageTitle.toUpperCase()}</span><h1>{pageTitle}</h1></div>}<div className="admin-header-actions"><NotificationCenter role="admin" onSelect={selectNotification}/><span className="admin-user-label">{adminLabel}</span><button className="admin-exit-button" aria-label="Log out" title="Log out" onClick={logout}><ExitIcon/></button></div></header>
      {toast && <div className={`admin-toast ${toast.type === "error" ? "admin-toast-error" : ""}`} role={toast.type === "error" ? "alert" : "status"}><span aria-hidden="true">{toast.type === "error" ? "!" : "✓"}</span> {toast.message}</div>}
      <div className="admin-content">
        {section === "overview" && <Overview
          stats={stats}
          recentUsers={recentUsers}
          requests={requests}
          setSection={changeSection}
          adminLabel={adminLabel}
          canViewUsers={adminProfile.role === "super_admin"}
          loading={dashboardLoading}
          error={dashboardError}
          onRetry={() => void load().catch((error) => handleRequestError(error, "Could not load dashboard data."))}
          onReviewRequest={(requestId) => router.push(`/admin/requested-courses?requestId=${encodeURIComponent(requestId)}`)}
        />}
        {section === "courses" && <AdminContentManager section="courses" notify={notify}/>}
        {section === "summaries" && <AdminContentManager section="summaries" notify={notify}/>}
        {section === "questions" && <AdminContentManager section="questions" notify={notify}/>}
        {section === "study-materials" && <StudyMaterialsOverview courses={courses} onOpen={(id) => router.push(`/admin/study-materials/${id}`)}/>}
        {section === "study-material-detail" && studyMaterialCourseId && <StudyMaterialsManager courseId={studyMaterialCourseId} onBack={() => router.push("/admin/study-materials")}/>}
        {section === "flagged-questions" && <FlaggedQuestionManager onCountsChange={updateFlaggedCounts}/>}
        {section === "banks" && <><BanksSection courses={courses} form={importForm} setForm={setImportForm} onImport={importCsv} prompt={csvPrompt}/>{importErrors.length > 0 && <div className="admin-import-errors" role="alert"><strong>Import needs attention:</strong><ul>{importErrors.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></div>}</>}
        {section === "modules" && <ModulesSection courses={courses} onModules={(id) => router.push(`/admin/modules/${id}`)}/>}
        {section === "users" && <UsersSection users={users} query={userSearch} setQuery={setUserSearch} loading={usersLoading} error={usersLoadError}/>}
        {section === "requests" && <RequestsSection requests={requests} onUpdate={updateRequest}/>}
        {section === "leaderboard" && <AdminLeaderboard rows={leaderboard} onRequestError={handleRequestError}/>}
      </div>
    </main>
    {sidebarOpen && <div className="admin-backdrop" onClick={() => setSidebarOpen(false)} />}
  </div>;
}

function getRequestCourseName(request: AdminRequest["request"]) {
  const parsed = request.requestText.match(/^([A-Z0-9-]{2,20})\s+(.+)$/i);
  return {
    code: request.courseCode?.trim() || parsed?.[1] || request.requestText,
    title: request.courseTitle?.trim() || parsed?.[2] || "",
  };
}

function formatTimeAgo(value: string) {
  const elapsedMs = Math.max(0, Date.now() - new Date(value).getTime());
  if (!Number.isFinite(elapsedMs)) return "recently";
  const minutes = Math.floor(elapsedMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function Overview({ stats, recentUsers, requests, setSection, adminLabel, canViewUsers, loading, error, onRetry, onReviewRequest }: {
  stats: AdminStats;
  recentUsers: { username: string; matriculationNumber: string; createdAt: string }[];
  requests: AdminRequest[];
  setSection: (s: string) => void;
  adminLabel: string;
  canViewUsers: boolean;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onReviewRequest: (requestId: string) => void;
}) {
  const numberFormat = new Intl.NumberFormat("en-US");
  const pendingRequests = requests.filter((item) => item.request.status === "Pending").slice(0, 3);
  const resolvedRequests = requests.filter((item) => item.request.status === "Approved" || item.request.status === "Declined").slice(0, 3);
  const cards = [
    { label: "Total users", value: stats.users, caption: "Community growth", tone: "green", icon: Users, href: canViewUsers ? "/admin/users" : undefined },
    { label: "Total courses", value: stats.courses, caption: "Available to students", tone: "blue", icon: BookOpen, href: "/admin/courses" },
    { label: "Total questions", value: stats.questions, caption: "Across all banks", tone: "purple", icon: ListChecks, href: "/admin/questions" },
    { label: "Mock attempts", value: stats.attempts, caption: "Practice sessions", tone: "orange", icon: ClipboardCheck },
  ];
  const requestSummary = stats.pending ? `${numberFormat.format(stats.pending)} waiting for review` : "All caught up";
  const flaggedSummary = stats.flaggedPending
    ? `${numberFormat.format(stats.flaggedPending)} pending (${numberFormat.format(stats.flaggedAiAudit)} AI audit, ${numberFormat.format(stats.flaggedStudentReport)} students)`
    : "All caught up";

  return <section className="admin-overview-page">
    <div className="admin-welcome admin-overview-welcome">
      <div>
        <span className="admin-kicker">ADMIN CONSOLE</span>
        <h2>Welcome back, {adminLabel}</h2>
        <p>Here&apos;s what&apos;s happening across NounStudyHub today.</p>
      </div>
      <button type="button" onClick={() => setSection("courses")}><Plus size={16} aria-hidden="true" /> Add course</button>
    </div>

    {error && <div className="admin-dashboard-error" role="alert"><span>{error}</span><button type="button" onClick={onRetry}>Retry</button></div>}

    <div className="admin-attention-card">
      <h3>NEEDS ATTENTION</h3>
      {loading ? <div className="admin-attention-skeletons" aria-label="Loading attention items"><span /><span /></div> : <>
        <Link className="admin-attention-row" href="/admin/requested-courses">
          <span className="admin-attention-icon purple"><FilePlus2 size={18} aria-hidden="true" /></span>
          <span className="admin-attention-copy"><strong>Course requests</strong><small>{requestSummary}</small></span>
          {stats.pending ? <ChevronRight className="admin-attention-end" size={18} aria-hidden="true" /> : <CheckCircle2 className="admin-attention-end caught-up" size={17} aria-label="All caught up" />}
        </Link>
        <Link className="admin-attention-row" href="/admin/flagged-questions">
          <span className="admin-attention-icon amber"><Flag size={17} aria-hidden="true" /></span>
          <span className="admin-attention-copy"><strong>Flagged questions</strong><small>{flaggedSummary}</small></span>
          {stats.flaggedPending ? <ChevronRight className="admin-attention-end" size={18} aria-hidden="true" /> : <CheckCircle2 className="admin-attention-end caught-up" size={17} aria-label="All caught up" />}
        </Link>
      </>}
    </div>

    <div className="admin-stat-grid admin-overview-stat-grid">
      {loading ? Array.from({ length: 4 }, (_, index) => <div className="admin-stat admin-stat-skeleton" key={index} aria-hidden="true"><span /><i /><i /><i /></div>) : cards.map(({ label, value, caption, tone, icon: Icon, href }) => {
        const content = <><span className={`admin-stat-icon ${tone}`}><Icon size={18} aria-hidden="true" /></span><small>{label}</small><strong>{numberFormat.format(value)}</strong><p>{caption}</p></>;
        return href
          ? <Link className="admin-stat admin-stat-link" href={href} key={label}>{content}</Link>
          : <div className="admin-stat" key={label}>{content}</div>;
      })}
    </div>

    <div className="admin-overview-grid admin-overview-content-grid">
      {canViewUsers && <div className="admin-panel admin-recent-panel">
        <div className="admin-panel-head"><div><h3>Recently registered</h3><p>New students joining the platform.</p></div><Link href="/admin/users">View all <span aria-hidden="true">→</span></Link></div>
        {loading ? <div className="admin-list-skeletons" aria-label="Loading recently registered students">{Array.from({ length: 5 }, (_, index) => <span key={index} />)}</div> : recentUsers.slice(0, 5).map((user) => <div className="admin-list-row admin-recent-row" key={user.username}>
          <span className="admin-mini-avatar">{user.username[0]?.toUpperCase() ?? "?"}</span>
          <div><strong>{user.username}</strong><small>{user.matriculationNumber}</small></div>
          <time>{new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</time>
        </div>)}
        {!loading && !recentUsers.length && <div className="admin-empty">No students registered yet.</div>}
      </div>}

      <div className="admin-panel admin-course-requests-panel">
        <div className="admin-panel-head"><div><h3>Course requests</h3><p>Review new course ideas from students.</p></div><Link href="/admin/requested-courses">View all <span aria-hidden="true">→</span></Link></div>
        {loading ? <div className="admin-request-skeletons" aria-label="Loading course requests"><span /><span /></div> : <>
          {pendingRequests.length ? <div className="admin-pending-request-list">{pendingRequests.map((item) => {
            const course = getRequestCourseName(item.request);
            return <div className="admin-pending-request" key={item.request.id}>
              <div className="admin-pending-request-copy"><strong><span>{course.code}</span>{course.title && <> · {course.title}</>}</strong><small>by {item.user.username} · {formatTimeAgo(item.request.createdAt)}</small></div>
              <button type="button" onClick={() => onReviewRequest(item.request.id)}><span>Review</span></button>
            </div>;
          })}</div> : <div className="admin-requests-caught-up"><CheckCircle2 size={17} aria-hidden="true" /><span>No pending requests. You&apos;re all caught up.</span></div>}
          {resolvedRequests.length > 0 && <>
            <h4 className="admin-resolved-label">RECENTLY RESOLVED</h4>
            <div className="admin-resolved-request-list">{resolvedRequests.map((item) => {
              const course = getRequestCourseName(item.request);
              return <div className="admin-resolved-request" key={item.request.id}>
                <span className="admin-resolved-request-copy"><strong>{course.code}{course.title && ` · ${course.title}`}</strong><small>by {item.user.username}</small></span>
                <span className={`admin-status ${item.request.status.toLowerCase()}`}>{item.request.status}</span>
              </div>;
            })}</div>
          </>}
        </>}
      </div>
    </div>

    <div className="admin-callout admin-dashboard-callout">
      <span><Sparkles size={18} aria-hidden="true" /></span>
      <div><strong>Question banks are the heart of the platform.</strong><p>Keep course content fresh with year-by-year imports.</p></div>
      <button type="button" onClick={() => setSection("banks")}>Manage question banks <span aria-hidden="true">→</span></button>
    </div>
  </section>;
}
function CoursesSection({ courses, form, setForm, onCreate, onModules }: { courses: AdminCourse[]; form: { code: string; title: string; description: string }; setForm: (v: { code: string; title: string; description: string }) => void; onCreate: () => void; onModules: (id: string) => void }) { return <><div className="admin-section-intro"><div><h2>Course library</h2><p>Add course-first learning spaces that students can discover instantly.</p></div><button onClick={onCreate}>Create course <span>→</span></button></div><div className="admin-create-form"><div><label>Course code<input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="ECO231"/></label><label>Course title<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Micro Economic Theory I"/></label><label>Description<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Short course description"/></label></div></div><div className="admin-course-table"><div className="admin-table-head"><span>Course</span><span>Questions</span><span>Content</span><span>Actions</span></div>{courses.map((course) => <div className="admin-table-row" key={course.id}><div><span className="admin-course-mark">{course.code[0]}</span><span><strong>{course.code}</strong><small>{course.title}</small></span></div><span>{course.questionCount}</span><span><span className="admin-content-pill">4 modules</span></span><div><button onClick={() => onModules(course.id)}>Manage modules</button><button>View</button></div></div>)}</div></>; }
function BanksSection({ courses, form, setForm, onImport, prompt }: { courses: AdminCourse[]; form: { courseId: string; year: string; csv: string }; setForm: (v: { courseId: string; year: string; csv: string }) => void; onImport: () => void; prompt: string }) { const [copied, setCopied] = useState(false); return <><div className="admin-section-intro"><div><h2>Question banks</h2><p>Import valid CSV question sets, year by year. Existing years append safely.</p></div><button onClick={() => document.getElementById("csv-import")?.scrollIntoView()}>+ Add questions</button></div><div className="bank-cards">{courses.map((course) => <div className="bank-card" key={course.id}><span className="admin-course-mark">{course.code[0]}</span><div><strong>{course.code}</strong><small>{course.title}</small></div><b>{course.questionCount} questions</b><span className="bank-years">2023 · 2024 · 2025 · 2026</span></div>)}</div><div id="csv-import" className="import-layout"><div className="admin-panel import-panel"><div className="admin-panel-head"><div><h3>Import CSV questions</h3><p>Validate first, then append to an existing or new year.</p></div><span className="step-badge">01 / 02</span></div><label>Course<select value={form.courseId} onChange={(e) => setForm({ ...form, courseId: e.target.value })}><option value="">Select a course</option>{courses.map((course) => <option key={course.id} value={course.id}>{course.code} · {course.title}</option>)}</select></label><label>Question-bank year<input type="number" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}/></label><label>CSV content<textarea value={form.csv} onChange={(e) => setForm({ ...form, csv: e.target.value })} rows={8} placeholder="question,questionType,optionA,optionB,optionC,optionD,correctAnswer,explanation&#10;…"/></label><button className="admin-primary-button" onClick={onImport}>Validate & import questions <span>→</span></button></div><div className="admin-panel prompt-panel"><div className="admin-panel-head"><div><h3>PDF → CSV prompt</h3><p>Copy this into your preferred AI tool.</p></div><span>AI helper</span></div><pre>{prompt}</pre><button onClick={() => { navigator.clipboard?.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? "✓ Copied" : "Copy AI prompt"}</button></div></div></>; }
function ModulesSection({ courses, onModules }: { courses: AdminCourse[]; onModules: (id: string) => void }) { return <><div className="admin-section-intro"><div><h2>Manage modules</h2><p>Open a dedicated course workspace to write summaries and organise modules.</p></div></div><div className="module-admin-cards">{courses.map((course) => <div key={course.id} className="module-admin-card"><span className="admin-course-mark">{course.code[0]}</span><div><strong>{course.code}</strong><small>{course.title}</small></div><span className="module-count">4 modules</span><button onClick={() => onModules(course.id)}>Open workspace →</button></div>)}</div></>; }
function UsersSection({ users, query, setQuery, loading, error }: { users: { username: string; email: string | null; matriculationNumber: string; phoneNumber: string | null; createdAt: string; isActive: boolean }[]; query: string; setQuery: (v: string) => void; loading: boolean; error: string }) {
  const [focused, setFocused] = useState(false);
  const normalized = query.trim().toLowerCase();
  const filteredUsers = users.filter((user) => `${user.username} ${user.email ?? ""} ${user.matriculationNumber} ${user.phoneNumber ?? ""}`.toLowerCase().includes(normalized));
  return <>
    <div className="admin-section-intro"><div><h2>Students</h2><p>Search, review and understand your student community.</p></div>
      <div className="admin-user-search-wrap"><label className="admin-search">⌕<input value={query} onFocus={() => setFocused(true)} onChange={(event) => { setQuery(event.target.value); setFocused(true); }} onKeyDown={(event) => { if (event.key === "Escape") setFocused(false); }} placeholder="Search username, email, matric number, or phone" aria-label="Search students" role="combobox" aria-autocomplete="list" aria-expanded={focused && Boolean(normalized)} aria-controls="admin-user-suggestions"/></label>
        {focused && normalized && <div id="admin-user-suggestions" className="admin-user-suggestions" role="listbox">{filteredUsers.slice(0, 8).map((user) => <button type="button" role="option" aria-selected={false} key={user.username} onMouseDown={(event) => event.preventDefault()} onClick={() => { setQuery(user.username); setFocused(false); }}><strong>{user.username}</strong><span>{user.matriculationNumber}</span></button>)}{!loading && !error && !filteredUsers.length && <div className="admin-user-no-results">No results found</div>}</div>}
      </div>
    </div>
    <div className="admin-panel admin-user-table"><div className="admin-table-head"><span>Student</span><span>Email</span><span>Matriculation</span><span>Phone</span><span>Joined</span><span>Status</span></div>{loading ? <div className="admin-empty" role="status">Loading student accounts…</div> : error ? <div className="admin-empty" role="alert">{error}</div> : filteredUsers.map((user) => <div className="admin-table-row" key={user.username}><div><span className="admin-mini-avatar">{user.username[0]}</span><span><strong>{user.username}</strong><small>Student</small></span></div><span className="admin-user-email">{user.email || "No email linked"}</span><span>{user.matriculationNumber}</span><span>{user.phoneNumber || "—"}</span><span>{new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</span><span className="admin-status approved">{user.isActive ? "Active" : "Suspended"}</span></div>)}{!loading && !error && !filteredUsers.length && <div className="admin-empty">{users.length ? "No results found" : "No student accounts found."}</div>}</div>
  </>;
}
function RequestsSection({ requests, onUpdate }: { requests: AdminRequest[]; onUpdate: (id: string, status: string) => Promise<void> }) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  async function decide(id: string, status: string) {
    if (pendingId) return;
    setPendingId(id);
    try { await onUpdate(id, status); }
    finally { setPendingId(null); }
  }
  return <><div className="admin-section-intro"><div><h2>Requested courses</h2><p>Listen to what students want to study next.</p></div></div><div className="admin-panel admin-requests-table">{requests.map((item) => <div id={`admin-request-${item.request.id}`} className="admin-request-full" key={item.request.id}><div><strong>{item.request.requestText}</strong><small>{item.user.username} · {new Date(item.request.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</small></div><span className={`admin-status ${item.request.status.toLowerCase()}`}>{item.request.status}</span><div className="request-actions"><button disabled={pendingId !== null || item.request.status !== "Pending"} onClick={() => void decide(item.request.id, "Approved")}>{pendingId === item.request.id ? "Saving…" : "Approve"}</button><button disabled={pendingId !== null || item.request.status !== "Pending"} onClick={() => void decide(item.request.id, "Declined")}>{pendingId === item.request.id ? "Saving…" : "Decline"}</button></div></div>)}{!requests.length && <div className="admin-empty">No course requests to review.</div>}</div></>;
}
function AdminLeaderboard({ rows, onRequestError }: { rows: AdminLeaderboardRow[]; onRequestError: (error: unknown, fallback: string) => void }) {
  const router = useRouter();
  const period = useSyncExternalStore(subscribeToLeaderboardPeriod, getLeaderboardPeriodFromUrl, getServerLeaderboardPeriod);
  const [periodRows, setPeriodRows] = useState(rows);
  const [rangeLabel, setRangeLabel] = useState("");
  const [loadedPeriod, setLoadedPeriod] = useState<LeaderboardPeriod | null>(null);
  const loading = loadedPeriod !== period;

  function choosePeriod(nextPeriod: LeaderboardPeriod) {
    if (nextPeriod === period) return;
    updateLeaderboardPeriodUrl(nextPeriod, (href, options) => router.replace(href, options));
  }

  useEffect(() => {
    let active = true;
    adminFetch(`/api/admin/leaderboard?period=${period}`)
      .then((response) => {
        if (!response.ok) throw new Error(response.data.error || "Could not load leaderboard.");
        const data = response.data as AdminLeaderboardResponse;
        if (active) {
          setPeriodRows(data.leaderboard);
          setRangeLabel(data.range?.label ?? "");
        }
      })
      .catch((error) => { if (active) onRequestError(error, "Could not load leaderboard."); })
      .finally(() => { if (active) setLoadedPeriod(period); });
    return () => { active = false; };
  }, [onRequestError, period]);

  return <>
    <div className="admin-section-intro">
      <div><h2 className="font-serif">Students leaderboard</h2><p>Best-performing students based on a meaningful history of completed mocks.</p></div>
    </div>
    <div className="leaderboard-period-control grid grid-cols-2 w-full h-12 p-1 rounded-[14px] bg-[#f0f4f1] gap-1" role="tablist" aria-label="Leaderboard period">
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
            event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-period="${nextPeriod}"]`)?.focus();
          } else if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            const nextPeriod = event.key === "Home" ? "last30" : "prev30";
            choosePeriod(nextPeriod);
            event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-period="${nextPeriod}"]`)?.focus();
          }
        }}
        onClick={() => choosePeriod(value)}
      ><span className="whitespace-nowrap">{label}</span></button>)}
    </div>
    <div className="leaderboard-period-range mt-3 flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#5b6b62]"><CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true"/><span className="whitespace-nowrap">{rangeLabel || "Loading date range…"}</span></div>
    <div className={`admin-panel admin-leader-table !rounded-[20px] !border-[#dfe9e2] !bg-white !p-5 shadow-xs ${loading ? "leaderboard-loading" : ""}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-lg font-semibold text-neutral-900">Top 30 students</h2>
          <p className="mt-1 text-xs text-[#5b6b62]">Ranked across all departments</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#e8f5ee] px-3 py-1 text-xs font-semibold text-[#0f8d5d]">All courses</span>
      </div>
      {periodRows.map((row, index) => <div className="flex items-center justify-between gap-3 border-b border-neutral-100 py-3 last:border-b-0" key={row.username}>
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="w-8 shrink-0 text-xs font-semibold tabular-nums text-[#5b6b62]">{formatOrdinalRank(index + 1)}</span>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e6f7eb] text-sm font-semibold text-[#0f8d5d]">{row.username[0]}</span>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-sm font-semibold text-neutral-900">{row.username}</strong>
            <small className="mt-0.5 block text-xs text-[#5b6b62]">{row.attempts} mocks · {row.average}% average score</small>
          </span>
        </div>
        {index < 3 ? <span className="shrink-0 text-xl text-amber-500" aria-label={`${formatOrdinalRank(index + 1)} place`}>✦</span> : <span className="w-5 shrink-0"/>}
      </div>)}
      {!loading && !periodRows.length && <div className="admin-empty">Leaderboard is forming as students complete more mocks.</div>}
    </div>
  </>;
}
