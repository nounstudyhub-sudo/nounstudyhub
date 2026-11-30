'use client';
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import AdminContentManager from "../../admin-content-manager";
import csvPrompt from "../../question-csv-prompt";
import { ExitIcon, NotificationCenter, type NotificationItem } from "../../../student-data-views";
import { getImportErrorMessage } from "@/lib/question-csv";
import FlaggedQuestionManager from "../../flagged-question-manager";
import StudyMaterialsOverview, { StudyMaterialsManager } from "../../study-materials-manager";
import { BookOpen } from "lucide-react";
import { useAdminProfile } from "../../admin-role-context";

type AdminStats = { users: number; courses: number; questions: number; attempts: number; pending: number; flaggedPending: number };
type FlaggedQuestionCounts = { pendingCount: number; dismissedCount: number; deletedCount: number };
type AdminCourse = { id: string; code: string; title: string; description: string; questionCount: number; materialPdfUrl?: string; summaryPdfUrl?: string };
type AdminRequest = { request: { id: string; requestText: string; status: string; createdAt: string; userId: string }; user: { username: string } };
type AdminUser = { username: string; email: string | null; matriculationNumber: string; phoneNumber: string | null; createdAt: string; isActive: boolean };
type AdminLeaderboardRow = { username: string; average: number; attempts: number };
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
  const router = useRouter();
  const adminProfile = useAdminProfile();
  const adminLabel = adminProfile.username?.trim() || adminProfile.email || "Admin";
  const visibleAdminNav = adminProfile.role === "super_admin"
    ? adminNav
    : adminNav.filter((item) => item.key !== "users" && item.key !== "leaderboard");
  const [section, setSection] = useState(initialSection);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [stats, setStats] = useState<AdminStats>({ users: 0, courses: 0, questions: 0, attempts: 0, pending: 0, flaggedPending: 0 });
  const [courses, setCourses] = useState<AdminCourse[]>([]);
  const [requests, setRequests] = useState<AdminRequest[]>([]);
  const [recentUsers, setRecentUsers] = useState<{ username: string; matriculationNumber: string; createdAt: string }[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [toast, setToast] = useState<{ message: string; type: "error" | "success" } | null>(null);
  const [courseForm, setCourseForm] = useState({ code: "", title: "", description: "" });
  const [importForm, setImportForm] = useState({ courseId: "", year: "2026", csv: "" });
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(initialSection === "users");
  const [usersLoadError, setUsersLoadError] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [leaderboard, setLeaderboard] = useState<AdminLeaderboardRow[]>([]);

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
    const res = await adminFetch("/api/admin/dashboard");
    if (!res.ok) throw new Error(res.data.error || "Could not load dashboard data.");
    setStats(res.data.stats);
    setRecentUsers(res.data.recentUsers);
    setRequests(res.data.requests);
    const cr = await adminFetch("/api/admin/courses");
    if (!cr.ok) throw new Error(cr.data.error || "Could not load courses.");
    setCourses(cr.data.courses);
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
          if (active) setStats(res.data.stats);
        })
        .catch((error) => {
          if (active) handleRequestError(error, "Could not refresh dashboard data.");
        });
    };
    const refreshNotifications = () => {
      adminFetch("/api/notifications")
        .then((res) => {
          if (!res.ok) throw new Error(res.data.error || "Could not refresh notifications.");
          if (active) {
            setNotifications(res.data.notifications || []);
            setUnreadNotificationCount(Number(res.data.unreadCount) || 0);
          }
        })
        .catch((error) => {
          if (active) handleRequestError(error, "Could not refresh notifications.");
        });
    };

    refreshNotifications();
    const interval = window.setInterval(() => {
      refreshDashboard();
      refreshNotifications();
    }, 10000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [handleRequestError]);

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
  const pageTitle = useMemo(() => section === "study-material-detail" ? "Study materials" : adminNav.find((item) => item.key === section)?.label || "Dashboard", [section]);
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
    try {
      if (!notification.readAt && !notification.read) {
        const res = await adminFetch("/api/notifications", { method: "PATCH", body: JSON.stringify({ id: notification.id }) });
        if (!res.ok) throw new Error(res.data.error || "Could not mark notification as read.");
        setNotifications((current) => current.map((item) => item.id === notification.id ? res.data.notification : item));
        setUnreadNotificationCount(Number(res.data.unreadCount) || 0);
      }
      if (notification.link) router.push(notification.link);
    } catch (error) {
      handleRequestError(error, "Could not open this notification.");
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
      <header className="admin-header"><button className="admin-menu-button" onClick={() => setSidebarOpen(true)} aria-label="Open menu">☰</button><div><span className="admin-breadcrumb">ADMIN / {pageTitle.toUpperCase()}</span><h1>{pageTitle}</h1></div><div className="admin-header-actions"><NotificationCenter variant="admin" notifications={notifications} unreadCountOverride={unreadNotificationCount} onSelect={(notification) => void selectNotification(notification)}/><span className="admin-user-label">{adminLabel}</span><button className="admin-exit-button" aria-label="Log out" title="Log out" onClick={logout}><ExitIcon/></button></div></header>
      {toast && <div className={`admin-toast ${toast.type === "error" ? "admin-toast-error" : ""}`} role={toast.type === "error" ? "alert" : "status"}><span aria-hidden="true">{toast.type === "error" ? "!" : "✓"}</span> {toast.message}</div>}
      <div className="admin-content">
        {section === "overview" && <Overview stats={stats} recentUsers={recentUsers} requests={requests} setSection={changeSection} adminLabel={adminLabel} canViewUsers={adminProfile.role === "super_admin"}/>}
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

function Overview({ stats, recentUsers, requests, setSection, adminLabel, canViewUsers }: { stats: AdminStats; recentUsers: { username: string; matriculationNumber: string; createdAt: string }[]; requests: AdminRequest[]; setSection: (s: string) => void; adminLabel: string; canViewUsers: boolean }) {
  const cards = [["Total users", stats.users, "↗ Community growth", "green"], ["Total courses", stats.courses, "Available to students", "blue"], ["Total questions", stats.questions, "Across all banks", "purple"], ["Mock attempts", stats.attempts, "Practice sessions", "orange"]];
  return <>
    <div className="admin-welcome"><div><span className="admin-kicker">ADMIN CONSOLE</span><h2>Welcome back {adminLabel}</h2><p>Here’s what’s happening across NounStudyHub today.</p></div><button onClick={() => setSection("courses")}>+ Add course</button></div>
    <div className="admin-stat-grid">{cards.map(([label, value, note, tone]) => <div className="admin-stat" key={label}><span className={`admin-stat-icon ${tone}`}>{tone === "green" ? "◯" : tone === "blue" ? "▤" : tone === "purple" ? "≡" : "↗"}</span><small>{label}</small><strong>{value}</strong><p>{note}</p></div>)}</div>
    <div className="admin-overview-grid">
      {canViewUsers && <div className="admin-panel"><div className="admin-panel-head"><div><h3>Recently registered</h3><p>New students joining the platform.</p></div><button onClick={() => setSection("users")}>View all →</button></div>{recentUsers.length ? recentUsers.map((user) => <div className="admin-list-row" key={user.username}><span className="admin-mini-avatar">{user.username[0]}</span><div><strong>{user.username}</strong><small>{user.matriculationNumber}</small></div><time>{new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</time></div>) : <div className="admin-empty">No students registered yet.</div>}</div>}
      <div className="admin-panel"><div className="admin-panel-head"><div><h3>Pending requests</h3><p>Course ideas from students.</p></div><button onClick={() => setSection("requests")}>View all →</button></div>{requests.slice(0, 4).map((item) => <div className="admin-request-row" key={item.request.id}><div><strong>{item.request.requestText}</strong><small>by {item.user.username}</small></div><span className={`admin-status ${item.request.status.toLowerCase()}`}>{item.request.status}</span></div>)}{!requests.length && <div className="admin-empty">No course requests yet.</div>}</div>
    </div>
    <div className="admin-callout"><span>✦</span><div><strong>Question banks are the heart of the platform.</strong><p>Keep course content fresh by importing past questions year by year. Existing years can receive additional questions without creating duplicates.</p></div><button onClick={() => setSection("banks")}>Manage question banks →</button></div>
  </>;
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
  return <><div className="admin-section-intro"><div><h2>Requested courses</h2><p>Listen to what students want to study next.</p></div></div><div className="admin-panel admin-requests-table">{requests.map((item) => <div className="admin-request-full" key={item.request.id}><div><strong>{item.request.requestText}</strong><small>{item.user.username} · {new Date(item.request.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</small></div><span className={`admin-status ${item.request.status.toLowerCase()}`}>{item.request.status}</span><div className="request-actions"><button disabled={pendingId !== null || item.request.status !== "Pending"} onClick={() => void decide(item.request.id, "Approved")}>{pendingId === item.request.id ? "Saving…" : "Approve"}</button><button disabled={pendingId !== null || item.request.status !== "Pending"} onClick={() => void decide(item.request.id, "Declined")}>{pendingId === item.request.id ? "Saving…" : "Decline"}</button></div></div>)}{!requests.length && <div className="admin-empty">No course requests to review.</div>}</div></>;
}
function AdminLeaderboard({ rows, onRequestError }: { rows: AdminLeaderboardRow[]; onRequestError: (error: unknown, fallback: string) => void }) {
  const [period, setPeriod] = useState<"this_month" | "last_month">("this_month");
  const [periodRows, setPeriodRows] = useState(rows);

  useEffect(() => {
    let active = true;
    adminFetch(`/api/admin/leaderboard?period=${period}`)
      .then((response) => {
        if (!response.ok) throw new Error(response.data.error || "Could not load leaderboard.");
        if (active) setPeriodRows(response.data.leaderboard);
      })
      .catch((error) => { if (active) onRequestError(error, "Could not load leaderboard."); });
    return () => { active = false; };
  }, [onRequestError, period]);

  return <>
    <div className="admin-section-intro">
      <div><h2>Platform leaderboard</h2><p>Best-performing students based on a meaningful history of completed mocks.</p></div>
    <div className="admin-leaderboard-filters"><span className="admin-note-pill">Minimum 2 mocks</span><label><span className="visually-hidden">Leaderboard period</span><select value={period} onChange={(event) => { setPeriodRows([]); setPeriod(event.target.value as typeof period); }}><option value="this_month">This month</option><option value="last_month">Last month</option></select></label></div>
    </div>
    <div className="admin-panel admin-leader-table">
      <div className="admin-table-head"><span>Rank</span><span>Student</span><span>Average performance</span><span>Completed mocks</span></div>
      {periodRows.map((row, index) => <div className="admin-table-row" key={row.username}><strong className="admin-rank">{String(index + 1).padStart(2, "0")}</strong><div><span className="admin-mini-avatar">{row.username[0]}</span><strong>{row.username}</strong></div><span className="admin-average">{row.average}%</span><span>{row.attempts}</span></div>)}
      {!periodRows.length && <div className="admin-empty">Leaderboard is forming as students complete more mocks.</div>}
    </div>
  </>;
}
