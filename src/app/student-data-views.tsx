'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock3,
  ClipboardCheck,
  FilePlus2,
  Flag,
  Heart,
  IdCard,
  KeyRound,
  ListChecks,
  Mail,
  Pencil,
  Phone,
  Plus,
  Send,
  Shield,
  Sparkles,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  UserRound,
  X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { StudyMaterialActions, type CourseStudyMaterials } from "./study-material-actions";
import DashboardCourseSearch from "./dashboard-course-search";
import searchStyles from "./dashboard-course-search.module.css";
import courseDetailStyles from "./student-course-content.module.css";
import requestStyles from "./student-requests.module.css";
import profileStyles from "./student-profile.module.css";
import { normalizeStudyMarkdown } from "@/lib/markdown-headings";
import type { StudentCourseOverview } from "@/lib/student-course-overview-types";

type Course = CourseStudyMaterials & { id: string; code: string; title: string; description: string; questionCount: number; favorite?: boolean };
type Attempt = { attempt: { id: string; type?: "PAST_QUESTION" | "AI_PRACTICE"; totalQuestions: number; correctAnswers: number; unanswered: number; percentage: number; startedAt: string; timeUsed: number }; course: Course };
type DashboardData = {
  attempts: Attempt[];
  metrics: { mocksCompleted: number; averageScore: number };
  continueStudying: null | { course: Course; viewedUnits: number; totalUnits: number; progressPercent: number; activeModuleTitle: string | null };
};

async function loadJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not load your study data.");
  return data as T;
}

function CourseIcon({ code }: { code: string }) {
  return <span className="attempt-course-icon">{code[0] || "C"}</span>;
}

export function StudentDashboard({ user, courses, onView, onCourse, onViewAll, onAttempt, savedCount }: {
  user: { username: string };
  courses: Course[];
  onView: (view: "courses" | "saved" | "history") => void;
  onCourse: (course: Course) => void;
  onViewAll: () => void;
  onAttempt: (item: Attempt) => void;
  savedCount: number;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadJson<DashboardData>("/api/dashboard").then(setData).catch((loadError: Error) => setError(loadError.message));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const active = data?.continueStudying;
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return <div className="dashboard-page">
    <div className="dashboard-top"><div className={searchStyles.dashboardTopContent}><p className="date-line">{today}</p><h1>Welcome back, {user.username} <span className="wave">✦</span></h1><p className="heading-muted">Ready for a little progress today?</p><DashboardCourseSearch courses={courses}/></div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="metric-grid">
      <div className="metric-card"><div className="metric-icon green">✓</div><div><span>Mocks completed</span><strong>{data?.metrics.mocksCompleted ?? "—"}</strong><small>Submitted mock exams</small></div></div>
      <div className="metric-card"><div className="metric-icon blue">↗</div><div><span>Average score</span><strong>{data ? `${data.metrics.averageScore}%` : "—"}</strong><small>Across completed attempts</small></div></div>
      <button className="metric-card clickable" onClick={() => onView("saved")}><div className="metric-icon orange">♡</div><div><span>Saved courses</span><strong>{savedCount}</strong><small>In your study space</small></div></button>
    </div>
    <div className="workspace-grid"><section className="main-column">
      <div className="section-row"><div><h2>Continue studying</h2><p>Pick up from the course you last opened.</p></div><button className="link-button" onClick={onViewAll}>View all courses <span aria-hidden="true">→</span></button></div>
      {active ? <div className="continue-card"><div className="continue-course-icon">{active.course.code[0]}</div><div className="continue-content"><div className="course-code">{active.course.code}{active.activeModuleTitle ? ` · ${active.activeModuleTitle}` : " · Recently opened"}</div><h3>{active.course.title}</h3><div className="progress-line"><span style={{ width: `${active.progressPercent}%` }}/></div><small>{active.viewedUnits} of {active.totalUnits} units opened · {active.progressPercent}%</small></div><button className="button" onClick={() => onCourse(active.course)}>Continue <span aria-hidden="true">→</span></button></div> : <div className="continue-card continue-empty"><div className="continue-content"><h3>{data ? "Choose a course to get started" : "Loading your study progress…"}</h3><small>{data ? "Your recently opened course will appear here." : ""}</small></div></div>}
      <div className="section-row gap-top"><div><h2>Recently attempted</h2><p>Your latest completed mock exams.</p></div><button className="link-button" onClick={() => onView("history")}>View history <span aria-hidden="true">→</span></button></div>
      <div className="attempt-list">{data?.attempts.map((item) => <button className="attempt-row" key={item.attempt.id} onClick={() => onAttempt(item)}><CourseIcon code={item.course.code}/><span className="attempt-info"><strong>{item.course.code}</strong><small>{item.course.title}</small><span className={`attempt-type-badge compact ${item.attempt.type === "AI_PRACTICE" ? "ai-practice" : "past-question"}`}>{item.attempt.type === "AI_PRACTICE" ? "✦ AI Practice" : "Past Question"}</span></span><span className="attempt-date">{new Date(item.attempt.startedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</span><span className="attempt-score"><strong>{item.attempt.correctAnswers}/{item.attempt.totalQuestions}</strong><small>{item.attempt.percentage}%</small></span><span aria-hidden="true">→</span></button>)}{data && !data.attempts.length && <div className="empty-state"><h3>No completed mocks yet</h3><p>Your results will appear here after your first mock.</p></div>}</div>
    </section><aside className="right-column"><div className="progress-card"><div className="section-row"><div><h2>Study progress</h2><p>Across your active course.</p></div></div>{active ? <><strong>{active.progressPercent}%</strong><div className="progress-line"><span style={{ width: `${active.progressPercent}%` }}/></div><small>{active.viewedUnits} of {active.totalUnits} units opened</small></> : <p className="small-note">Open a course unit to start tracking your progress.</p>}</div><div className="favorites-mini"><div className="section-row"><div><h2>Saved courses</h2><p>{savedCount} in your library</p></div><button className="link-button" onClick={() => onView("saved")}>Open <span aria-hidden="true">→</span></button></div></div></aside></div>
  </div>;
}

export function StudentHistory({ onOpen }: { onOpen: (item: Attempt) => void }) {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "AI_PRACTICE" | "PAST_QUESTION">("ALL");
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadJson<{ attempts: Attempt[] }>("/api/mock/history").then((data) => setAttempts(data.attempts)).catch((loadError: Error) => setError(loadError.message));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    const matches = attempts.filter((item) =>
      `${item.course.code} ${item.course.title}`.toLowerCase().includes(text)
      && (typeFilter === "ALL" || (item.attempt.type ?? "PAST_QUESTION") === typeFilter),
    );
    return text ? matches.sort((first, second) => Number(`${second.course.code} ${second.course.title}`.toLowerCase().startsWith(text)) - Number(`${first.course.code} ${first.course.title}`.toLowerCase().startsWith(text))) : matches;
  }, [attempts, query, typeFilter]);

  return <div><div className="page-heading"><div><div className="eyebrow">YOUR PRACTICE JOURNEY</div><h1>Mock history</h1><p>Review every attempt and see how your confidence is building.</p></div></div>
    <div className="student-history-search"><div className="history-toolbar"><label className="search-field"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} onFocus={() => setFocused(true)} placeholder="Search course history" aria-label="Search course history"/><span className="search-result-count">{filtered.length}</span></label><select className="history-type-filter" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)} aria-label="Filter by attempt type"><option value="ALL">All attempt types</option><option value="PAST_QUESTION">Past Question</option><option value="AI_PRACTICE">AI Practice</option></select></div>
      {focused && query.trim() && <div className="autocomplete history-autocomplete" role="listbox" aria-label="Matching course history">{filtered.slice(0, 8).map((item) => <button type="button" role="option" aria-selected={false} key={item.attempt.id} onMouseDown={(event) => event.preventDefault()} onClick={() => { setFocused(false); onOpen(item); }}><span className="mini-course-icon">{item.course.code[0]}</span><span><strong>{item.course.code}</strong><small>{item.course.title}</small></span></button>)}{!filtered.length && <div className="autocomplete-empty">No results found</div>}</div>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="history-card"><div className="history-head"><span>Course / Type</span><span>Date attempted</span><span>Result</span><span/></div>{filtered.map((item) => <button className="history-row" key={item.attempt.id} onClick={() => onOpen(item)}><span className="history-course"><i className="course-icon-small blue">{item.course.code[0]}</i><span><strong>{item.course.code}</strong><small>{item.course.title}</small><span className={`attempt-type-badge compact ${item.attempt.type === "AI_PRACTICE" ? "ai-practice" : "past-question"}`}>{item.attempt.type === "AI_PRACTICE" ? "✦ AI Practice" : "Past Question"}</span></span></span><span>{new Date(item.attempt.startedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</span><span className="history-result"><strong>{item.attempt.correctAnswers}/{item.attempt.totalQuestions}</strong><small>{item.attempt.percentage}% score</small></span><span aria-hidden="true">→</span></button>)}{!error && !filtered.length && <div className="empty-state"><h3>{query || typeFilter !== "ALL" ? "No matching attempts" : "No mock history yet"}</h3><p>{query || typeFilter !== "ALL" ? "Try changing the course search or attempt type." : "Completed mock exams will appear here."}</p></div>}</div>
  </div>;
}

type CourseContent = StudentCourseOverview;

function formatCourseCount(count: number, singular: string, plural = `${singular}s`) {
  return `${new Intl.NumberFormat("en").format(count)} ${count === 1 ? singular : plural}`;
}

export function StudentCourseContent({
  course,
  initialData = null,
  initialError = "",
  initialUnit = null,
  onInitialUnitOpened,
  onMock,
  isSaved = Boolean(course.favorite),
  onToggleSave,
}: {
  course: Course;
  initialData?: CourseContent | null;
  initialError?: string;
  initialUnit?: { courseId: string; moduleId: string; unitId: string } | null;
  onInitialUnitOpened?: () => void;
  onMock: (year?: number, availableQuestions?: number) => void;
  isSaved?: boolean;
  onToggleSave?: (course: Course) => Promise<boolean>;
}) {
  const [data, setData] = useState<CourseContent | null>(initialData);
  const [moduleId, setModuleId] = useState<string | null>(null);
  const [unitId, setUnitId] = useState<string | null>(null);
  const [error, setError] = useState(initialError);
  const [retryCount, setRetryCount] = useState(0);
  const [saved, setSaved] = useState(isSaved);
  const [savePending, setSavePending] = useState(false);

  useEffect(() => {
    if (initialData || (initialError && retryCount === 0)) return;
    let active = true;
    loadJson<CourseContent>(`/api/courses/${encodeURIComponent(course.id)}`)
      .then((result) => { if (active) setData(result); })
      .catch((loadError: Error) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [course.id, initialData, initialError, retryCount]);

  const activeModule = data?.modules.find((module) => module.id === moduleId) ?? null;
  const activeUnit = activeModule?.units.find((unit) => unit.id === unitId) ?? null;
  const showLoading = !data && !error;

  const track = useCallback(async (nextModuleId?: string, nextUnitId?: string) => {
    await fetch("/api/study-progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId: course.id, moduleId: nextModuleId, unitId: nextUnitId }),
    }).catch(() => undefined);
  }, [course.id]);

  useEffect(() => {
    if (!data || !initialUnit || initialUnit.courseId !== course.id) return;
    const targetModule = data.modules.find((module) => module.id === initialUnit.moduleId);
    const targetUnit = targetModule?.units.find((unit) => unit.id === initialUnit.unitId);
    const timer = window.setTimeout(() => {
      if (targetModule && targetUnit) {
        setModuleId(targetModule.id);
        setUnitId(targetUnit.id);
        void track(targetModule.id, targetUnit.id);
      }
      onInitialUnitOpened?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [course.id, data, initialUnit, onInitialUnitOpened, track]);

  async function toggleSave() {
    if (!onToggleSave || savePending) return;
    const previous = saved;
    setSaved(!previous);
    setSavePending(true);
    try {
      if (!await onToggleSave(course)) setSaved(previous);
    } finally {
      setSavePending(false);
    }
  }

  const banks = data ? data.banks.slice().sort((first, second) => {
    const firstAi = first.source === "ai_summary" || first.name?.toLowerCase() === "ai generated summary";
    const secondAi = second.source === "ai_summary" || second.name?.toLowerCase() === "ai generated summary";
    if (firstAi !== secondAi) return firstAi ? 1 : -1;
    return (second.year ?? Number.NEGATIVE_INFINITY) - (first.year ?? Number.NEGATIVE_INFINITY);
  }) : [];

  if (!activeModule && !activeUnit && showLoading) {
    return <div className={`${courseDetailStyles.page} course-content-page student-course-page`} aria-busy="true">
      <div className={courseDetailStyles.overviewGrid}>
        <section className={courseDetailStyles.hero} role="status" aria-label="Loading course">
          <div className={courseDetailStyles.heroTop}>
            <span className={courseDetailStyles.loadingTile} />
            <span className={courseDetailStyles.courseHeading}>
              <span className={courseDetailStyles.loadingCode} />
              <span className={courseDetailStyles.loadingTitle} />
            </span>
            <span className={courseDetailStyles.loadingSave} />
          </div>
          <div className={courseDetailStyles.stats}>
            <span className={courseDetailStyles.statSkeleton} />
            <span className={courseDetailStyles.statSkeleton} />
          </div>
          <div className={courseDetailStyles.heroLoading}><span /><span /></div>
        </section>
        <aside className={courseDetailStyles.materialsCard} aria-hidden="true">
          <h2>Study materials</h2>
          <div className={courseDetailStyles.materialSkeleton}><span /><span /></div>
        </aside>
        <section className={courseDetailStyles.modulesSection} aria-hidden="true">
          <div className={courseDetailStyles.sectionHeading}><div><h2>Course modules</h2><p>Build understanding one module at a time.</p></div></div>
          <div className={courseDetailStyles.listCard}>
            {[0, 1].map((item) => <div className={courseDetailStyles.listSkeleton} key={item}><span /><span /><span /></div>)}
          </div>
        </section>
        <section className={courseDetailStyles.banksSection} aria-hidden="true">
          <div className={courseDetailStyles.sectionHeading}><div><h2>Question banks</h2></div></div>
          <div className={courseDetailStyles.listCard}>
            {[0, 1].map((item) => <div className={courseDetailStyles.listSkeleton} key={item}><span /><span /><span /></div>)}
          </div>
        </section>
      </div>
    </div>;
  }

  if (!activeModule && !activeUnit) {
    const courseNotFound = error.toLowerCase().includes("course not found");
    return <div className={`${courseDetailStyles.page} course-content-page student-course-page`}>
      {courseNotFound
        ? <section className={courseDetailStyles.notFound} role="alert">
            <h1>Course not found</h1>
            <p>This course is no longer available.</p>
          </section>
        : error
          ? <section className={courseDetailStyles.loadError} role="alert">
              <p>{error}</p>
              <button type="button" onClick={() => { setData(null); setError(""); setRetryCount((count) => count + 1); }}>Retry</button>
            </section>
          : data && <div className={courseDetailStyles.overviewGrid}>
              <article className={courseDetailStyles.hero}>
                <div className={courseDetailStyles.heroTop}>
                  <span className={courseDetailStyles.letterTile} aria-hidden="true">{course.code.slice(0, 1) || "C"}</span>
                  <div className={courseDetailStyles.courseHeading}>
                    <span className={courseDetailStyles.courseCode}>{course.code}</span>
                    <h1>{course.title}</h1>
                  </div>
                  <button
                    type="button"
                    className={`${courseDetailStyles.saveButton} ${saved ? courseDetailStyles.saved : ""}`}
                    aria-pressed={saved}
                    aria-label={saved ? "Remove saved course" : "Save course"}
                    disabled={savePending || !onToggleSave}
                    onClick={() => void toggleSave()}
                  >
                    <Heart size={16} aria-hidden="true" fill={saved ? "currentColor" : "none"} />
                    <span>{saved ? "Saved" : "Save"}</span>
                  </button>
                </div>
                <div className={courseDetailStyles.stats}>
                  {showLoading
                    ? <><span className={courseDetailStyles.statSkeleton} /><span className={courseDetailStyles.statSkeleton} /></>
                    : <><span className={courseDetailStyles.statChip}><ListChecks size={14} aria-hidden="true" />{formatCourseCount(data.course.questionCount, "question")}</span>
                        <span className={courseDetailStyles.statChip}><BookOpen size={14} aria-hidden="true" />{formatCourseCount(data.modules.length, "module")}</span></>}
                </div>
                {showLoading && <div className={courseDetailStyles.heroLoading} aria-hidden="true"><span /><span /></div>}
                {!showLoading && <>
                  <button type="button" className={courseDetailStyles.mockButton} onClick={() => onMock()}>
                    Attempt a mock <ArrowRight size={17} aria-hidden="true" />
                  </button>
                  <a className={courseDetailStyles.askTutor} href={`/dashboard?view=ai-chat&course=${encodeURIComponent(course.id)}`}>
                    <Sparkles size={16} aria-hidden="true" /> Ask AI tutor about this course
                  </a>
                </>}
              </article>

              <aside className={courseDetailStyles.materialsCard}>
                <h2>Study materials</h2>
                {showLoading
                  ? <div className={courseDetailStyles.materialSkeleton} aria-hidden="true"><span /><span /></div>
                  : <StudyMaterialActions course={data.course} variant="course-card" />}
              </aside>

              <section className={courseDetailStyles.modulesSection} aria-labelledby="student-course-modules-title">
                <div className={courseDetailStyles.sectionHeading}>
                  <div>
                    <h2 id="student-course-modules-title">Course modules</h2>
                    <p>Build understanding one module at a time.</p>
                  </div>
                </div>
                {showLoading
                  ? <div className={courseDetailStyles.listCard} aria-label="Loading modules" role="status">{[0, 1, 2].map((item) => <div className={courseDetailStyles.listSkeleton} key={item}><span /><span /><span /></div>)}</div>
                  : <div className={courseDetailStyles.listCard}>
                      {data.modules.map((module, index) => {
                        const hasUnits = module.units.length > 0;
                        const rowContent = <>
                          <span className={courseDetailStyles.numberTile}>{String(index + 1).padStart(2, "0")}</span>
                          <span className={courseDetailStyles.rowText}>
                            <strong>{module.title}</strong>
                            <small>{hasUnits ? formatCourseCount(module.units.length, "unit") : "No units yet"}</small>
                          </span>
                          <ChevronRight className={courseDetailStyles.rowChevron} size={17} aria-hidden="true" />
                        </>;
                        return <Link
                          className={`${courseDetailStyles.moduleRow} student-module-row`}
                          key={module.id}
                          href={`/courses/${encodeURIComponent(course.id)}/modules/${encodeURIComponent(module.id)}`}
                          onClick={() => { void track(module.id); }}
                        >{rowContent}</Link>;
                      })}
                      {!data.modules.length && <p className={courseDetailStyles.emptyMessage}>Course modules will appear here once they are added.</p>}
                    </div>}
              </section>

              <section className={courseDetailStyles.banksSection} aria-labelledby="student-course-banks-title">
                <div className={courseDetailStyles.sectionHeading}>
                  <div><h2 id="student-course-banks-title">Question banks</h2></div>
                  {!showLoading && <span className={courseDetailStyles.sectionCount}>{formatCourseCount(banks.length, "bank")}</span>}
                </div>
                {showLoading
                  ? <div className={courseDetailStyles.listCard} aria-label="Loading question banks" role="status">{[0, 1].map((item) => <div className={courseDetailStyles.listSkeleton} key={item}><span /><span /><span /></div>)}</div>
                  : <div className={courseDetailStyles.listCard}>
                      {banks.map((bank) => {
                        const isAiBank = bank.source === "ai_summary" || bank.name?.toLowerCase() === "ai generated summary";
                        const bankName = isAiBank ? "AI generated summary" : bank.year === null ? bank.name || "Question bank" : String(bank.year);
                        return <button
                          type="button"
                          className={`${courseDetailStyles.bankRow}${bank.questionCount ? "" : ` ${courseDetailStyles.emptyBank}`}`}
                          key={bank.id}
                          disabled={!bank.questionCount}
                          aria-label={bank.questionCount
                            ? `${bankName}, ${formatCourseCount(bank.questionCount, "question")}`
                            : `${bankName}, No questions yet`}
                          onClick={() => onMock(bank.year ?? undefined, bank.questionCount)}
                        >
                          <span className={`${courseDetailStyles.bankTile}${isAiBank ? ` ${courseDetailStyles.aiBankTile}` : ""}`}>
                            {isAiBank ? <Sparkles size={16} aria-hidden="true" /> : <CalendarDays size={16} aria-hidden="true" />}
                          </span>
                          <span className={courseDetailStyles.rowText}>
                            <strong>{bankName}{isAiBank && <span className={courseDetailStyles.aiBadge}>AI</span>}</strong>
                            <small>{bank.questionCount ? formatCourseCount(bank.questionCount, "question") : "No questions yet"}</small>
                          </span>
                          {bank.questionCount > 0 && <ChevronRight className={courseDetailStyles.rowChevron} size={17} aria-hidden="true" />}
                        </button>;
                      })}
                      {!banks.length && <p className={courseDetailStyles.emptyMessage}>Question banks will appear here once questions are added.</p>}
                    </div>}
              </section>
            </div>}
    </div>;
  }

  return <div className="course-content-page student-course-page">
    <button className="back-link" onClick={() => activeUnit ? setUnitId(null) : setModuleId(null)}>← {activeUnit ? "Back to units" : "Back to modules"}</button>
    <header className="course-hero">
      <div className="course-hero-icon">{course.code.slice(0, 1)}</div>
      <div>
        <span className="course-code">{course.code}</span>
        <h1>{course.title}</h1>
        <p>{course.description}</p>
        <div className="course-detail-meta">
          <span>{data?.course.questionCount ?? course.questionCount} questions available</span>
          <span>{data?.modules.length ?? "—"} learning modules</span>
          <span>Past-question practice</span>
        </div>
      </div>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {data && <StudyMaterialActions course={data.course} />}
    <div className={`course-detail-grid ${activeModule ? "student-course-detail-active" : ""}`}>
      <main className="detail-main">
        <section className="course-content-section">
          <div className="section-row">
            <div>
              <h2>{activeUnit?.title ?? activeModule?.title ?? "Course modules"}</h2>
              <p>{activeUnit ? activeModule?.title : activeModule ? `${activeModule.units.length} units` : "Build understanding one module at a time."}</p>
            </div>
          </div>
          {!data && !error && <div className="course-empty-state" role="status">Loading course content…</div>}
          {activeModule && !activeUnit && <div className="module-list">
            {activeModule.units.map((unit, index) => <button type="button" className="module-row student-module-row" key={unit.id} onClick={() => { setUnitId(unit.id); void track(activeModule.id, unit.id); }}>
              <span className="module-number">{String(index + 1).padStart(2, "0")}</span>
              <div><strong>{unit.title}</strong><small>Study unit</small></div>
              <span className="module-status">View unit</span>
              <span className="icon" aria-hidden="true">›</span>
            </button>)}
            {!activeModule.units.length && <div className="empty-state"><h3>No units available</h3><p>Study units will appear here when they are added.</p></div>}
          </div>}
          {activeUnit && <article className="database-unit-content"><div className="eyebrow">{activeModule?.title}</div><h2>{activeUnit.title}</h2><div className="database-unit-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{normalizeStudyMarkdown(activeUnit.content)}</ReactMarkdown></div></article>}
        </section>
      </main>
    </div>
  </div>;
}

type CourseRequest = {
  id: string;
  requestText: string;
  courseCode?: string | null;
  courseTitle?: string | null;
  status: string;
  createdAt: string;
  courseId?: string | null;
  declineReason?: string | null;
  supportersCount?: number;
  isOwner?: boolean;
  supportedByMe?: boolean;
};
type CourseMatch = { id: string; code: string; title: string };
type CourseRequestCheck = {
  existing: CourseMatch | null;
  pending: { requestId: string; count: number; requestedByMe: boolean; code: string; title: string } | null;
};

export function TrashIcon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>;
}

export function ExitIcon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/><polyline points="14 17 19 12 14 7"/><line x1="9" y1="12" x2="19" y2="12"/></svg>;
}

export function NotificationBellIcon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M20 4c1.5 1.5 2 3.5 2 5"/></svg>;
}

export function StudentRequests() {
  const [courseCode, setCourseCode] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [requests, setRequests] = useState<CourseRequest[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedAttempt, setSubmittedAttempt] = useState(false);
  const [codeTouched, setCodeTouched] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [courseCheck, setCourseCheck] = useState<CourseRequestCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [supportingId, setSupportingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const titleValue = courseTitle.replace(/\s+/g, " ").trim();
  const codeError = (submittedAttempt || codeTouched || courseCode.length > 0) && !/^(?=.*[A-Z0-9])[A-Z0-9_]{3,12}$/.test(courseCode)
    ? "Enter 3–12 letters, numbers, or underscores."
    : "";
  const titleError = (submittedAttempt || titleTouched || courseTitle.length > 0) && (titleValue.length < 3 || titleValue.length > 120)
    ? "Enter a course title between 3 and 120 characters."
    : "";
  const pendingLimitReached = pendingCount >= 3;
  const pendingMatch = courseCheck?.pending ?? null;
  const existingMatch = courseCheck?.existing ?? null;

  const refresh = useCallback(async () => {
    const data = await loadJson<{ requests: CourseRequest[]; pendingCount?: number }>("/api/requests", { cache: "no-store" });
    setRequests(data.requests);
    setPendingCount(data.pendingCount ?? data.requests.filter((item) => item.status.toLowerCase() === "pending").length);
    setListError("");
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      refresh()
        .catch((loadError: Error) => {
          if (active) setListError(loadError.message || "Your requests could not be loaded.");
        })
        .finally(() => {
          if (active) setListLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [refresh]);

  useEffect(() => {
    const code = courseCode.trim();
    const title = titleValue;
    if (!code && !title) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setChecking(true);
      const params = new URLSearchParams({ code, title });
      loadJson<CourseRequestCheck>(`/api/courses/check?${params.toString()}`, { signal: controller.signal, cache: "no-store" })
        .then((result) => {
          if (!controller.signal.aborted) setCourseCheck(result);
        })
        .catch(() => {
          if (!controller.signal.aborted) setCourseCheck(null);
        })
        .finally(() => {
          if (!controller.signal.aborted) setChecking(false);
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [courseCode, titleValue]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedAttempt(true);
    setError("");
    if (codeError || titleError || pendingLimitReached || existingMatch || pendingMatch) return;
    setSubmitting(true);
    try {
      const data = await loadJson<{ request: CourseRequest; pendingCount?: number }>("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseCode, courseTitle: titleValue }),
      });
      setRequests((current) => [...current.filter((item) => item.id !== data.request.id), data.request]
        .sort((first, second) => new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime()));
      setPendingCount(data.pendingCount ?? pendingCount + 1);
      setCourseCode("");
      setCourseTitle("");
      setCourseCheck(null);
      setChecking(false);
      setSubmittedAttempt(false);
      setCodeTouched(false);
      setTitleTouched(false);
      setError("");
      setToast("Request sent. We'll tell you when it's reviewed.");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not submit request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function supportRequest() {
    if (!pendingMatch || supportingId) return;
    setSupportingId(pendingMatch.requestId);
    setError("");
    try {
      const data = await loadJson<{ request: CourseRequest; pendingCount: number }>(
        `/api/course-requests/${encodeURIComponent(pendingMatch.requestId)}/support`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      setRequests((current) => [...current.filter((item) => item.id !== data.request.id), data.request]
        .sort((first, second) => new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime()));
      setPendingCount(data.pendingCount);
      setCourseCheck((current) => current?.pending
        ? { ...current, pending: { ...current.pending, count: data.request.supportersCount ? data.request.supportersCount + 1 : current.pending.count + 1, requestedByMe: true } }
        : current);
      setToast("You’re on the list. We’ll let you know when it’s reviewed.");
    } catch (supportError) {
      setError(supportError instanceof Error ? supportError.message : "Could not support this request.");
    } finally {
      setSupportingId(null);
    }
  }

  async function cancelRequest(requestId: string) {
    if (!window.confirm("Cancel this request?") || cancellingId) return;
    setCancellingId(requestId);
    setError("");
    try {
      const data = await loadJson<{ pendingCount: number }>(
        `/api/course-requests/${encodeURIComponent(requestId)}/cancel`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      setRequests((current) => current.filter((item) => item.id !== requestId));
      setPendingCount(data.pendingCount);
      setToast("Request cancelled.");
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : "Could not cancel this request.");
    } finally {
      setCancellingId(null);
    }
  }

  return <div className={requestStyles.page}>
    <header className={requestStyles.header}>
      <div className={requestStyles.eyebrow}>GROW THE LIBRARY</div>
      <h1>Request a course</h1>
      <p>Can&apos;t find your course? Tell us the code and title and we&apos;ll review it.</p>
    </header>

    <section className={requestStyles.steps} aria-label="How course requests work">
      {[
        ["1", "Submit", "code and title"],
        ["2", "We review", "we check it"],
        ["3", "You’re told", "in your bell"],
      ].map(([number, title, detail]) => <div className={requestStyles.step} key={number}>
        <span className={requestStyles.stepNumber}>{number}</span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </div>)}
    </section>

    <section className={requestStyles.formCard} aria-labelledby="request-form-title">
      <div className={requestStyles.cardHeading}>
        <span className={requestStyles.plusTile}><Plus size={21} strokeWidth={2.2} aria-hidden="true" /></span>
        <h2 id="request-form-title">What should we add?</h2>
      </div>
      <form className={requestStyles.form} onSubmit={submit} noValidate>
        <label className={requestStyles.field}>
          <span>Course code</span>
          <input
            value={courseCode}
            required
            onBlur={() => setCodeTouched(true)}
            onChange={(event) => {
              setCourseCode(event.target.value.replace(/\s+/g, "").toUpperCase().slice(0, 12));
              setCourseCheck(null);
              setChecking(false);
              setError("");
            }}
            placeholder="e.g. ECO123"
            autoComplete="off"
            maxLength={12}
            aria-invalid={Boolean(codeError)}
            aria-describedby="request-code-help request-code-error"
            disabled={pendingLimitReached || submitting}
          />
          <small id="request-code-help" className={requestStyles.helper}>Letters and numbers, like ECO231 or BFN203_262.</small>
          <span id="request-code-error" className={requestStyles.fieldError} aria-live="polite">{codeError}</span>
        </label>

        <label className={requestStyles.field}>
          <span>Course title</span>
          <input
            value={courseTitle}
            required
            onChange={(event) => {
              setCourseTitle(event.target.value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s{2,}/g, " "));
              setCourseCheck(null);
              setChecking(false);
              setError("");
            }}
            onBlur={() => {
              setTitleTouched(true);
              setCourseTitle((value) => value.replace(/\s+/g, " ").trim());
            }}
            placeholder="e.g. Introduction to Economics"
            autoComplete="off"
            maxLength={120}
            aria-invalid={Boolean(titleError)}
            aria-describedby="request-title-error"
            disabled={pendingLimitReached || submitting}
          />
          <span id="request-title-error" className={requestStyles.fieldError} aria-live="polite">{titleError}</span>
        </label>

        <div className={requestStyles.liveCheck} aria-live="polite" aria-atomic="true">
          {checking && <span className={requestStyles.checking}>Checking the library and open requests…</span>}
          {existingMatch && <div className={`${requestStyles.notice} ${requestStyles.existingNotice}`}>
            <span className={requestStyles.courseTile}>{existingMatch.code.slice(0, 1)}</span>
            <div className={requestStyles.noticeCopy}>
              <strong>This course is already in the library</strong>
              <span><b>{existingMatch.code}</b> · {existingMatch.title}</span>
            </div>
            <Link className={requestStyles.noticeButton} href={`/courses/${encodeURIComponent(existingMatch.id)}`}>View course <span aria-hidden="true">→</span></Link>
          </div>}
          {!existingMatch && pendingMatch && <div className={`${requestStyles.notice} ${requestStyles.pendingNotice}`}>
            <Users size={20} aria-hidden="true" />
            <div className={requestStyles.noticeCopy}>
              <strong>{pendingMatch.requestedByMe ? "You already requested this" : `Already requested by ${pendingMatch.count} ${pendingMatch.count === 1 ? "student" : "students"}`}</strong>
              <span><b>{pendingMatch.code}</b>{pendingMatch.title && <> · {pendingMatch.title}</>}</span>
            </div>
            {!pendingMatch.requestedByMe && <button className={requestStyles.supportButton} type="button" onClick={() => void supportRequest()} disabled={supportingId === pendingMatch.requestId || pendingLimitReached}>
              {supportingId === pendingMatch.requestId ? "Adding…" : "I need this too"}
            </button>}
          </div>}
        </div>

        {pendingLimitReached && <p className={requestStyles.limitNotice} role="status">You already have 3 pending requests. Cancel one or wait for it to be reviewed before submitting another.</p>}
        {error && <p className={requestStyles.submitError} role="alert">{error}</p>}

        {existingMatch ? <button className={`${requestStyles.submitButton} ${requestStyles.disabledButton}`} type="button" disabled>Already in the library</button>
          : pendingMatch ? <button className={`${requestStyles.submitButton} ${requestStyles.disabledButton}`} type="button" disabled>{pendingMatch.requestedByMe ? "Already requested" : "Support the open request above"}</button>
            : <button className={requestStyles.submitButton} type="submit" disabled={submitting || pendingLimitReached || Boolean(codeError || titleError) || !courseCode || !titleValue}>
              {submitting ? <><span className={requestStyles.spinner} aria-hidden="true" />Sending…</> : <><Send size={17} aria-hidden="true" />Submit request</>}
            </button>}
        <p className={requestStyles.limitHelper}>You can have up to 3 pending requests at a time.</p>
      </form>
    </section>

    <section className={requestStyles.requestsCard} aria-labelledby="your-requests-title">
      <div className={requestStyles.requestsHeading}>
        <div>
          <h2 id="your-requests-title">Your requests</h2>
          <p>Current status of each course suggestion.</p>
        </div>
        <span className={requestStyles.requestCount}>{requests.length}</span>
      </div>
      {listLoading ? <div className={requestStyles.skeletonList} role="status" aria-label="Loading your requests">
        {Array.from({ length: 3 }, (_, index) => <div className={requestStyles.skeletonRow} key={index}><span /><span /><i /></div>)}
      </div> : listError ? <div className={requestStyles.listError} role="alert">
        <p>{listError}</p><button type="button" onClick={() => {
          setListLoading(true);
          refresh().catch((loadError: Error) => setListError(loadError.message || "Your requests could not be loaded."))
            .finally(() => setListLoading(false));
        }}>Retry</button>
      </div> : requests.length ? <div className={requestStyles.requestList}>
        {requests.map((item) => {
          const status = item.status.toLowerCase();
          const label = status === "approved" ? "Approved" : status === "declined" ? "Declined" : "Pending";
          return <article className={requestStyles.requestItem} key={item.id}>
            <div className={requestStyles.requestRow}>
              <div className={requestStyles.requestDetails}>
                <strong>{item.courseCode ? `${item.courseCode} ${item.courseTitle ?? ""}`.trim() : item.requestText}</strong>
                <small>{formatRequestDate(item.createdAt)}</small>
              </div>
              <span className={`${requestStyles.statusChip} ${status === "approved" ? requestStyles.approved : status === "declined" ? requestStyles.declined : requestStyles.pending}`}>
                {status === "approved" ? <CircleCheck size={14} aria-hidden="true" /> : status === "declined" ? <CircleX size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />}
                {label}
              </span>
            </div>
            {status === "pending" && item.isOwner !== false && <button className={requestStyles.cancelButton} type="button" disabled={cancellingId === item.id} onClick={() => void cancelRequest(item.id)}>
              {cancellingId === item.id ? "Cancelling…" : "Cancel request"}
            </button>}
            {status === "approved" && item.courseId && <Link className={requestStyles.viewCourseLink} href={`/courses/${encodeURIComponent(item.courseId)}`}>View course <span aria-hidden="true">→</span></Link>}
            {status === "declined" && item.declineReason && <p className={requestStyles.declineReason}>Reason: {item.declineReason}</p>}
          </article>;
        })}
      </div> : <div className={requestStyles.emptyState}>
        <BookOpen size={24} aria-hidden="true" />
        <strong>You haven&apos;t requested a course yet.</strong>
        <span>When you can&apos;t find one, send it here.</span>
      </div>}
    </section>
    <div className={requestStyles.toast} role="status" aria-live="polite" aria-atomic="true">{toast}</div>
  </div>;
}

function formatRequestDate(value: string) {
  const date = new Date(value);
  const now = new Date();
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
    return "Sent today";
  }
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

type ProfileDashboardData = {
  attempts: Array<{
    attempt: { id: string; type?: "PAST_QUESTION" | "AI_PRACTICE"; startedAt: string; submittedAt?: string; percentage: number };
    course: { code: string; title: string };
  }>;
  metrics: { mocksCompleted: number; averageScore: number };
  favorites: unknown[];
};

type ProfileActivityEvent = {
  id: string;
  title: string;
  createdAt: Date;
  kind: "account" | "mock" | "profile";
};

function profileDateTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (date.toDateString() === now.toDateString()) return `Today, ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return `${day}, ${time}`;
}

function formatProfilePhone(value: string | null) {
  if (!value) return "";
  const digits = value.replace(/\D/g, "");
  const national = digits.startsWith("234") ? digits.slice(3) : digits;
  if (national.length === 10) return `+234 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
  return value;
}

function normalizeProfilePhone(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return { phone: "", error: "" };
  if (!/^[+()\d\s-]+$/.test(trimmed)) {
    return { phone: "", error: "Enter a valid Nigerian phone number." };
  }
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+") && !digits.startsWith("234")) {
    return { phone: "", error: "This profile can save Nigerian numbers only. Use a +234 number." };
  }
  let national = digits.startsWith("234") ? digits.slice(3) : digits;
  if (national.startsWith("0")) national = national.slice(1);
  if (national.length !== 10) {
    return { phone: "", error: "Enter a 10-digit Nigerian number, optionally with a +234 prefix." };
  }
  return { phone: `+234-${national}`, error: "" };
}

export function StudentProfile({ user, onSave, onDelete, onViewActivity }: {
  user: { username: string; matriculationNumber: string; phoneNumber: string | null; email?: string | null; emailVerified?: boolean; createdAt: string; isActive: boolean };
  onSave: (phone: string) => Promise<void>;
  onDelete: () => void | Promise<void>;
  onViewActivity: () => void;
}) {
  const [phoneDraft, setPhoneDraft] = useState(formatProfilePhone(user.phoneNumber));
  const [phoneSheetOpen, setPhoneSheetOpen] = useState(false);
  const [phoneSaving, setPhoneSaving] = useState(false);
  const [phoneError, setPhoneError] = useState("");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [studyReminders, setStudyReminders] = useState(true);
  const [accountUpdates, setAccountUpdates] = useState(true);
  const [profileUpdatedAt, setProfileUpdatedAt] = useState<Date | null>(null);
  const [dashboardData, setDashboardData] = useState<ProfileDashboardData | null>(null);
  const [authProviders, setAuthProviders] = useState<string[] | null>(null);
  const [profileDataLoading, setProfileDataLoading] = useState(true);
  const [profileDataError, setProfileDataError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [toast, setToast] = useState("");
  const dialogRef = useRef<HTMLElement | null>(null);

  const createdAt = new Date(user.createdAt);
  const joinedShort = createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const joinedLong = createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const dialogOpen = phoneSheetOpen || passwordOpen || preferencesOpen || deleteOpen;

  const loadProfileData = useCallback(async () => {
    setProfileDataLoading(true);
    setProfileDataError("");
    try {
      const [dashboard, profile] = await Promise.all([
        loadJson<ProfileDashboardData>("/api/dashboard"),
        loadJson<{ user: { authProviders?: string[] } }>("/api/profile"),
      ]);
      setDashboardData(dashboard);
      setAuthProviders(profile.user.authProviders ?? []);
    } catch (loadError) {
      setDashboardData(null);
      setAuthProviders([]);
      setProfileDataError(loadError instanceof Error ? loadError.message : "Profile activity could not be loaded.");
    } finally {
      setProfileDataLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadProfileData(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadProfileData]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const closeDialog = useCallback(() => {
    setPhoneSheetOpen(false);
    setPasswordOpen(false);
    setPreferencesOpen(false);
    setDeleteOpen(false);
  }, []);

  useEffect(() => {
    if (!dialogOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
    const getFocusables = () => Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector));
    const focusables = getFocusables();
    const initialFocus = dialog.querySelector<HTMLElement>("input:not([type='checkbox']):not([disabled])") ?? focusables[0];
    initialFocus?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function trapFocus(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (event.key !== "Tab") return;
      const currentFocusables = getFocusables();
      if (!currentFocusables.length) return;
      const first = currentFocusables[0];
      const last = currentFocusables[currentFocusables.length - 1];
      if (!dialog || !dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", trapFocus);
    return () => {
      document.removeEventListener("keydown", trapFocus);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [closeDialog, dialogOpen]);

  const activityEvents = useMemo(() => {
    const events: ProfileActivityEvent[] = [];
    const accountCreated = new Date(user.createdAt);
    if (Number.isFinite(accountCreated.getTime())) {
      events.push({ id: "account-created", title: "Account created", createdAt: accountCreated, kind: "account" });
    }
    if (profileUpdatedAt) {
      events.push({ id: "profile-updated", title: "Profile updated", createdAt: profileUpdatedAt, kind: "profile" });
    }
    for (const item of dashboardData?.attempts ?? []) {
      if (item.attempt.type === "AI_PRACTICE") continue;
      const date = new Date(item.attempt.submittedAt ?? item.attempt.startedAt);
      if (!Number.isFinite(date.getTime())) continue;
      events.push({
        id: item.attempt.id,
        title: `Completed a mock · ${item.course.code} · ${item.attempt.percentage}%`,
        createdAt: date,
        kind: "mock",
      });
    }
    return events.sort((first, second) => second.createdAt.getTime() - first.createdAt.getTime()).slice(0, 3);
  }, [dashboardData, profileUpdatedAt, user.createdAt]);

  async function savePhone(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeProfilePhone(phoneDraft);
    if (normalized.error) {
      setPhoneError(normalized.error);
      return;
    }
    setPhoneSaving(true);
    setPhoneError("");
    try {
      await onSave(normalized.phone);
      setPhoneDraft(formatProfilePhone(normalized.phone || null));
      setProfileUpdatedAt(new Date());
      setPhoneSheetOpen(false);
      setToast("Phone number updated");
    } catch (saveError) {
      setPhoneError(saveError instanceof Error ? saveError.message : "Could not save your phone number.");
    } finally {
      setPhoneSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError("");
    if (newPassword.length < 8) { setPasswordError("Use at least 8 characters."); return; }
    if (newPassword !== confirmPassword) { setPasswordError("Passwords do not match."); return; }
    setPasswordBusy(true);
    try {
      await loadJson("/api/auth/recover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: user.username, matriculationNumber: user.matriculationNumber, newPassword, confirmPassword }) });
      setPasswordOpen(false);
      setNewPassword("");
      setConfirmPassword("");
      setToast("Password updated successfully");
    } catch (passwordSubmitError) {
      setPasswordError(passwordSubmitError instanceof Error ? passwordSubmitError.message : "Could not change password.");
    } finally {
      setPasswordBusy(false);
    }
  }

  function saveNotificationPreferences() {
    window.localStorage.setItem("nounstudyhub-notification-preferences", JSON.stringify({ studyReminders, accountUpdates }));
    setPreferencesOpen(false);
    setToast("Notification preferences saved on this device");
  }

  function openNotificationPreferences() {
    const stored = window.localStorage.getItem("nounstudyhub-notification-preferences");
    if (stored) {
      try {
        const preferences = JSON.parse(stored) as { studyReminders?: boolean; accountUpdates?: boolean };
        if (typeof preferences.studyReminders === "boolean") setStudyReminders(preferences.studyReminders);
        if (typeof preferences.accountUpdates === "boolean") setAccountUpdates(preferences.accountUpdates);
      } catch {
        window.localStorage.removeItem("nounstudyhub-notification-preferences");
      }
    }
    setPreferencesOpen(true);
  }

  async function confirmDeleteAccount() {
    if (deleteConfirmation.trim() !== user.username) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await onDelete();
    } catch (deleteSubmitError) {
      setDeleteError(deleteSubmitError instanceof Error ? deleteSubmitError.message : "Could not delete your account.");
    } finally {
      setDeleteBusy(false);
    }
  }

  const googleConnected = authProviders?.includes("google") ?? false;
  const googleLinkSupported = Boolean(user.email);
  const googleConnectHref = "/auth/login?next=%2Fdashboard%3Fview%3Dprofile";
  const statsAvailable = Boolean(dashboardData
    && dashboardData.metrics
    && typeof dashboardData.metrics.mocksCompleted === "number"
    && typeof dashboardData.metrics.averageScore === "number"
    && Array.isArray(dashboardData.favorites));

  return <div className={profileStyles.page}>
    <header className={profileStyles.header}>
      <h1>My profile</h1>
      <p>Keep your details up to date.</p>
    </header>

    <div className={profileStyles.columns}>
      <div className={profileStyles.leftColumn}>
        <section className={profileStyles.hero} aria-label="Student account overview">
          <div className={profileStyles.heroIdentity}>
            <span className={profileStyles.avatar} aria-hidden="true">{user.username.slice(0, 1).toUpperCase()}</span>
            <div className={profileStyles.heroDetails}>
              <h2>{user.username}</h2>
              <p>Student account <span aria-hidden="true">·</span> Joined {joinedShort}</p>
              <div className={profileStyles.statuses}>
                <span className={user.isActive ? profileStyles.activeStatus : profileStyles.inactiveStatus}>
                  <i aria-hidden="true" />{user.isActive ? "Active" : "Inactive"}
                </span>
                {user.emailVerified && <span className={profileStyles.verifiedStatus}><Check size={12} aria-hidden="true" />Email verified</span>}
              </div>
            </div>
          </div>
          {profileDataLoading && <div className={profileStyles.statsSkeleton} aria-label="Loading profile statistics" role="status"><i/><i/><i/></div>}
          {statsAvailable && dashboardData && <div className={profileStyles.stats}>
            <div><strong>{dashboardData.metrics.mocksCompleted.toLocaleString("en-US")}</strong><span>Mocks</span></div>
            <div><strong>{dashboardData.metrics.averageScore.toLocaleString("en-US")}%</strong><span>Average</span></div>
            <div><strong>{dashboardData.favorites.length.toLocaleString("en-US")}</strong><span>Saved</span></div>
          </div>}
        </section>

        <section className={profileStyles.card} aria-labelledby="profile-details-title">
          <h2 className={profileStyles.cardTitle} id="profile-details-title">Account details</h2>
          <div className={profileStyles.details}>
            <div className={profileStyles.detailRow}>
              <div className={profileStyles.detailLabel}><UserRound size={18} aria-hidden="true"/><span>Username</span></div>
              <strong className={profileStyles.detailValue}>{user.username}</strong>
            </div>
            <div className={`${profileStyles.detailRow} ${profileStyles.emailRow}`}>
              <div className={profileStyles.detailLabel}><Mail size={18} aria-hidden="true"/><span>Email</span></div>
              {user.email ? <div className={profileStyles.emailValue}>
                <strong>{user.email}</strong>
                {user.emailVerified && <span className={profileStyles.verifiedPill}><Check size={11} aria-hidden="true"/>Verified</span>}
              </div> : <div className={profileStyles.emailValue}>
                <strong>Not linked</strong>
                <Link className={profileStyles.linkEmail} href="/auth/login?linkEmail=1">Link email <ArrowRight size={13} aria-hidden="true"/></Link>
                <small>Add an email to log in with Google and recover your account.</small>
              </div>}
            </div>
            <div className={profileStyles.detailRow}>
              <div className={profileStyles.detailLabel}><IdCard size={18} aria-hidden="true"/><span>Matriculation number</span></div>
              <strong className={profileStyles.detailValue}>{user.matriculationNumber}</strong>
            </div>
            <div className={profileStyles.detailRow}>
              <div className={profileStyles.detailLabel}><CalendarDays size={18} aria-hidden="true"/><span>Date joined</span></div>
              <strong className={profileStyles.detailValue}>{joinedLong}</strong>
            </div>
            <div className={`${profileStyles.detailRow} ${profileStyles.phoneRow}`}>
              <div className={profileStyles.detailLabel}><Phone size={18} aria-hidden="true"/><span>Phone <small>optional</small></span></div>
              <strong className={profileStyles.detailValue}>{formatProfilePhone(user.phoneNumber) || "Not added"}</strong>
              <button type="button" className={profileStyles.phoneEdit} onClick={() => { setPhoneDraft(formatProfilePhone(user.phoneNumber)); setPhoneError(""); setPhoneSheetOpen(true); }}>
                <Pencil size={14} aria-hidden="true"/>Edit
              </button>
            </div>
          </div>
        </section>
      </div>

      <div className={profileStyles.rightColumn}>
        <section className={profileStyles.card} aria-labelledby="profile-security-title">
          <h2 className={profileStyles.cardTitle} id="profile-security-title">Sign-in and security</h2>
          <div className={profileStyles.securityRows}>
            <button type="button" className={profileStyles.securityRow} onClick={() => { setPasswordError(""); setPasswordOpen(true); }}>
              <span className={profileStyles.securityIcon}><KeyRound size={17} aria-hidden="true"/></span>
              <span className={profileStyles.securityText}><strong>Password</strong><small>Change your password</small></span>
              <ChevronRight size={17} aria-hidden="true"/>
            </button>
            {(googleConnected || googleLinkSupported) && <div className={profileStyles.securityRow}>
              <span className={profileStyles.securityIcon}><ShieldCheck size={17} aria-hidden="true"/></span>
              <span className={profileStyles.securityText}><strong>Google sign-in</strong><small>Log in faster with Google</small></span>
              {googleConnected
                ? <span className={profileStyles.connected}><Check size={12} aria-hidden="true"/>Connected</span>
                : <Link className={profileStyles.connectLink} href={googleConnectHref}>Connect <ArrowRight size={13} aria-hidden="true"/></Link>}
            </div>}
            <button type="button" className={profileStyles.securityRow} onClick={openNotificationPreferences}>
              <span className={profileStyles.securityIcon}><Bell size={17} aria-hidden="true"/></span>
              <span className={profileStyles.securityText}><strong>Notification preferences</strong><small>Choose what you hear about</small></span>
              <ChevronRight size={17} aria-hidden="true"/>
            </button>
          </div>
        </section>

        {profileDataLoading ? <section className={`${profileStyles.card} ${profileStyles.activityCard}`} aria-label="Loading recent activity" role="status">
          <h2 className={profileStyles.cardTitle}>Recent activity</h2>
          <div className={profileStyles.activitySkeleton}><i/><i/><i/></div>
        </section> : activityEvents.length > 0 && <section className={`${profileStyles.card} ${profileStyles.activityCard}`} aria-labelledby="profile-activity-title">
          <h2 className={profileStyles.cardTitle} id="profile-activity-title">Recent activity</h2>
          <div className={profileStyles.activityList}>
            {activityEvents.map((event) => <div className={profileStyles.activityRow} key={event.id}>
              <span className={profileStyles.activityIcon}>
                {event.kind === "mock" ? <ClipboardCheck size={16} aria-hidden="true"/> : event.kind === "profile" ? <Pencil size={15} aria-hidden="true"/> : <UserPlus size={16} aria-hidden="true"/>}
              </span>
              <span className={profileStyles.activityText}><strong>{event.title}</strong><small>{profileDateTime(event.createdAt.toISOString())}</small></span>
            </div>)}
          </div>
          <button type="button" className={profileStyles.activityLink} onClick={onViewActivity}>View all activity <ArrowRight size={14} aria-hidden="true"/></button>
        </section>}

        <aside className={profileStyles.privacyNote}>
          <Shield size={20} aria-hidden="true"/>
          <p>Your data stays yours. Your details are only used to personalise your study experience.</p>
          <Link href="/privacy">Privacy policy <ArrowRight size={13} aria-hidden="true"/></Link>
        </aside>

        <section className={profileStyles.dangerCard} aria-labelledby="profile-danger-title">
          <div>
            <span className={profileStyles.dangerEyebrow}>DANGER ZONE</span>
            <h2 id="profile-danger-title">Delete account</h2>
            <p>Permanently remove your account and study history.</p>
          </div>
          <button type="button" className={profileStyles.deleteButton} onClick={() => { setDeleteConfirmation(""); setDeleteError(""); setDeleteOpen(true); }}>
            <Trash2 size={15} aria-hidden="true"/>Delete
          </button>
        </section>
      </div>
    </div>

    {profileDataError && !profileDataLoading && <div className={profileStyles.loadError} role="alert">{profileDataError}<button type="button" onClick={() => void loadProfileData()}>Retry</button></div>}
    <footer className={profileStyles.footer}>© 2026 NounStudyHub. All rights reserved.</footer>
    <div className={profileStyles.toast} role="status" aria-live="polite" aria-atomic="true">{toast}</div>

    {phoneSheetOpen && <div className={profileStyles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setPhoneSheetOpen(false); }}>
      <section className={profileStyles.sheet} role="dialog" aria-modal="true" aria-labelledby="profile-phone-title" ref={dialogRef} tabIndex={-1}>
        <button type="button" className={profileStyles.closeButton} aria-label="Close phone editor" onClick={() => setPhoneSheetOpen(false)}><X size={19} aria-hidden="true"/></button>
        <span className={profileStyles.sheetIcon}><Phone size={18} aria-hidden="true"/></span>
        <h2 id="profile-phone-title">Edit phone number</h2>
        <p>Your phone number is optional and can be removed at any time.</p>
        <form className={profileStyles.sheetForm} onSubmit={(event) => void savePhone(event)}>
          <label htmlFor="profile-phone-input">Phone number <span>optional</span></label>
          <input id="profile-phone-input" type="tel" inputMode="tel" autoComplete="tel" value={phoneDraft} onChange={(event) => { setPhoneDraft(event.target.value); setPhoneError(""); }} placeholder="+234 705 871 2144"/>
          <small>Use a 10-digit Nigerian number, or include the +234 prefix. Leave blank to remove it.</small>
          {phoneError && <p className={profileStyles.formError} role="alert">{phoneError}</p>}
          <div className={profileStyles.sheetActions}>
            <button type="button" className={profileStyles.secondaryButton} onClick={() => setPhoneSheetOpen(false)} disabled={phoneSaving}>Cancel</button>
            <button type="submit" className={profileStyles.primaryButton} disabled={phoneSaving}>{phoneSaving ? "Saving…" : "Save"}</button>
          </div>
        </form>
      </section>
    </div>}

    {passwordOpen && <div className={profileStyles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setPasswordOpen(false); }}>
      <section className={profileStyles.sheet} role="dialog" aria-modal="true" aria-labelledby="student-password-title" ref={dialogRef} tabIndex={-1}>
        <button type="button" className={profileStyles.closeButton} aria-label="Close password form" onClick={() => setPasswordOpen(false)}><X size={19} aria-hidden="true"/></button>
        <span className={profileStyles.sheetIcon}><KeyRound size={18} aria-hidden="true"/></span>
        <h2 id="student-password-title">Change password</h2>
        <p>Choose a new password with at least 8 characters.</p>
        <form className={profileStyles.sheetForm} onSubmit={(event) => void changePassword(event)}>
          <label htmlFor="profile-new-password">New password</label>
          <input id="profile-new-password" type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required/>
          <label htmlFor="profile-confirm-password">Confirm new password</label>
          <input id="profile-confirm-password" type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required/>
          {passwordError && <p className={profileStyles.formError} role="alert">{passwordError}</p>}
          <div className={profileStyles.sheetActions}>
            <button type="button" className={profileStyles.secondaryButton} onClick={() => setPasswordOpen(false)} disabled={passwordBusy}>Cancel</button>
            <button className={profileStyles.primaryButton} type="submit" disabled={passwordBusy}>{passwordBusy ? "Updating…" : "Update password"}</button>
          </div>
        </form>
      </section>
    </div>}

    {preferencesOpen && <div className={profileStyles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setPreferencesOpen(false); }}>
      <section className={profileStyles.sheet} role="dialog" aria-modal="true" aria-labelledby="student-preferences-title" ref={dialogRef} tabIndex={-1}>
        <button type="button" className={profileStyles.closeButton} aria-label="Close notification preferences" onClick={() => setPreferencesOpen(false)}><X size={19} aria-hidden="true"/></button>
        <span className={profileStyles.sheetIcon}><Bell size={18} aria-hidden="true"/></span>
        <h2 id="student-preferences-title">Notification preferences</h2>
        <p>Choose which updates you would like to receive on this device.</p>
        <label className={profileStyles.preferenceToggle}><span><strong>Study reminders</strong><small>Updates about your study activity</small></span><input type="checkbox" checked={studyReminders} onChange={(event) => setStudyReminders(event.target.checked)}/></label>
        <label className={profileStyles.preferenceToggle}><span><strong>Account updates</strong><small>Important changes to your account</small></span><input type="checkbox" checked={accountUpdates} onChange={(event) => setAccountUpdates(event.target.checked)}/></label>
        <div className={profileStyles.sheetActions}><button type="button" className={profileStyles.secondaryButton} onClick={() => setPreferencesOpen(false)}>Cancel</button><button type="button" className={profileStyles.primaryButton} onClick={saveNotificationPreferences}>Save preferences</button></div>
      </section>
    </div>}

    {deleteOpen && <div className={profileStyles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget && !deleteBusy) setDeleteOpen(false); }}>
      <section className={`${profileStyles.sheet} ${profileStyles.deleteSheet}`} role="dialog" aria-modal="true" aria-labelledby="profile-delete-title" ref={dialogRef} tabIndex={-1}>
        <button type="button" className={profileStyles.closeButton} aria-label="Close delete account confirmation" disabled={deleteBusy} onClick={() => setDeleteOpen(false)}><X size={19} aria-hidden="true"/></button>
        <span className={profileStyles.deleteSheetIcon}><Trash2 size={18} aria-hidden="true"/></span>
        <h2 id="profile-delete-title">Delete your account?</h2>
        <p>This permanently removes your account, saved courses, mocks, requests, notifications, and study history. This cannot be undone.</p>
        <label className={profileStyles.confirmLabel} htmlFor="profile-delete-confirm">Type your username <strong>{user.username}</strong> to confirm</label>
        <input id="profile-delete-confirm" className={profileStyles.confirmInput} value={deleteConfirmation} onChange={(event) => { setDeleteConfirmation(event.target.value); setDeleteError(""); }} autoComplete="off"/>
        {deleteError && <p className={profileStyles.formError} role="alert">{deleteError}</p>}
        <div className={profileStyles.sheetActions}>
          <button type="button" className={profileStyles.secondaryButton} disabled={deleteBusy} onClick={() => setDeleteOpen(false)}>Cancel</button>
          <button type="button" className={profileStyles.dangerConfirmButton} disabled={deleteBusy || deleteConfirmation.trim() !== user.username} onClick={() => void confirmDeleteAccount()}>
            <Trash2 size={15} aria-hidden="true"/>{deleteBusy ? "Deleting…" : "Delete account"}
          </button>
        </div>
      </section>
    </div>}
  </div>;
}

export type NotificationItem = {
  id: string;
  type?: string;
  title?: string | null;
  message: string;
  createdAt: string;
  isRead?: boolean;
  read?: boolean;
  readAt?: string | null;
  link?: string | null;
  meta?: Record<string, unknown>;
};

function notificationTime(value: string) {
  const date = new Date(value);
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return date.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", " at");
}

function notificationAction(type?: string) {
  if (type === "summary_ready") return "Review summary →";
  if (type === "summary_added") return "Open course →";
  if (type === "course_requested") return "Review request →";
  if (type === "question_flagged") return "Review flagged question →";
  if (type === "mock_submitted") return "View submission →";
  if (type === "user_joined") return "View student →";
  if (type === "course_added" || type === "request_approved") return "Open course →";
  if (type === "request_declined") return "Request a course →";
  if (type === "flag_reviewed") return "View mock history →";
  if (type === "leaderboard_event") return "View leaderboard →";
  if (type === "leaderboard_admin") return "View admin leaderboard →";
  return null;
}

function NotificationTypeIcon({ type }: { type?: string }) {
  if (type === "user_joined") return <UserPlus size={18}/>;
  if (type === "mock_submitted") return <ClipboardCheck size={18}/>;
  if (type === "question_flagged") return <Flag size={18}/>;
  if (type === "course_requested") return <FilePlus2 size={18}/>;
  if (type === "request_approved") return <CircleCheck size={18}/>;
  if (type === "request_declined") return <CircleX size={18}/>;
  if (type === "course_added") return <BookOpen size={18}/>;
  if (type === "flag_reviewed") return <ShieldCheck size={18}/>;
  if (type === "motivation") return <Sparkles size={18}/>;
  if (type === "leaderboard_event" || type === "leaderboard_admin") return <Sparkles size={18}/>;
  return <BookOpen size={18}/>;
}

function notificationIconTileClass(type?: string) {
  if (type === "user_joined") return "bg-[#e9f1fb] text-[#3979b2]";
  if (type === "mock_submitted" || type === "course_added" || type === "request_approved") return "bg-[#e6f7eb] text-[#0f8d5d]";
  if (type === "question_flagged" || type === "flag_reviewed" || type === "motivation" || type === "leaderboard_event" || type === "leaderboard_admin") return "bg-[#fff3dc] text-[#bd8230]";
  if (type === "course_requested") return "bg-[#eeebfa] text-[#6b4fb8]";
  if (type === "request_declined") return "bg-[#fdecec] text-[#d4535b]";
  return "bg-[#e6f7eb] text-[#0f8d5d]";
}

export function NotificationCenter({ onSelect, role }: {
  onSelect: (notification: NotificationItem) => void | Promise<void>;
  role: "student" | "admin";
}) {
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const notificationsEndpoint = role === "admin" ? "/api/admin/notifications" : "/api/notifications";
  const markReadEndpoint = `${notificationsEndpoint}/mark-read`;
  const markAllReadEndpoint = `${notificationsEndpoint}/mark-all-read`;

  const refresh = useCallback(async () => {
    const response = await fetch(notificationsEndpoint, { credentials: "include", cache: "no-store" });
    const data = await response.json() as { notifications?: NotificationItem[]; unreadCount?: number; error?: string };
    if (!response.ok) throw new Error(data.error || "Could not refresh notifications.");
    setNotifications(data.notifications ?? []);
    setUnreadCount(Number(data.unreadCount) || 0);
    setError("");
  }, [notificationsEndpoint]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh().catch(() => setError("Couldn’t load notifications. Please try again."));
    }, 0);
    const interval = window.setInterval(() => {
      void refresh().catch(() => setError("Couldn’t load notifications. Please try again."));
    }, 30000);
    const onFocus = () => void refresh().catch(() => setError("Couldn’t load notifications. Please try again."));
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      void refresh().catch(() => setError("Couldn’t load notifications. Please try again."));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, refresh]);

  const closePanel = useCallback((restoreFocus = false) => {
    setOpen(false);
    setConfirmClear(false);
    if (restoreFocus) window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) closePanel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel(true);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closePanel, open]);

  useEffect(() => {
    const timer = window.setTimeout(() => closePanel(), 0);
    return () => window.clearTimeout(timer);
  }, [pathname, closePanel]);

  useEffect(() => {
    const onDrawerOpen = () => closePanel();
    window.addEventListener("student-sidebar-open", onDrawerOpen);
    window.addEventListener("student-view-change", onDrawerOpen);
    window.addEventListener("admin-sidebar-open", onDrawerOpen);
    return () => {
      window.removeEventListener("student-sidebar-open", onDrawerOpen);
      window.removeEventListener("student-view-change", onDrawerOpen);
      window.removeEventListener("admin-sidebar-open", onDrawerOpen);
    };
  }, [closePanel]);

  async function markAllRead() {
    const previousNotifications = notifications;
    const previousUnreadCount = unreadCount;
    const now = new Date().toISOString();
    setNotifications((current) => current.map((item) => ({ ...item, isRead: true, read: true, readAt: now })));
    setUnreadCount(0);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(markAllReadEndpoint, {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json() as { unreadCount?: number; error?: string };
      if (!response.ok) throw new Error(data.error || "Could not mark notifications as read.");
      setUnreadCount(Number(data.unreadCount) || 0);
    } catch (requestError) {
      setNotifications(previousNotifications);
      setUnreadCount(previousUnreadCount);
      setError("Couldn’t mark notifications as read. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function clearAll() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(notificationsEndpoint, { method: "DELETE", credentials: "include" });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not clear notifications.");
      setNotifications([]);
      setUnreadCount(0);
      setConfirmClear(false);
    } catch (requestError) {
      setError("Couldn’t clear notifications. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function selectNotification(notification: NotificationItem) {
    if (!notification.isRead && !notification.read && !notification.readAt) {
      const previousNotifications = notifications;
      const previousUnreadCount = unreadCount;
      setNotifications((current) => current.map((item) => item.id === notification.id
        ? { ...item, isRead: true, read: true, readAt: new Date().toISOString() }
        : item));
      setUnreadCount((count) => Math.max(0, count - 1));
      try {
        const response = await fetch(markReadEndpoint, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: notification.id }),
        });
        const data = await response.json() as { notification?: NotificationItem; unreadCount?: number; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not mark notification as read.");
        const updatedNotification = data.notification;
        if (updatedNotification) setNotifications((current) => current.map((item) => item.id === notification.id ? updatedNotification : item));
        setUnreadCount(Number(data.unreadCount) || 0);
      } catch (requestError) {
        setNotifications(previousNotifications);
        setUnreadCount(previousUnreadCount);
        setError("Couldn’t mark notification as read. Please try again.");
      }
    }
    closePanel();
    try {
      await onSelect(notification);
    } catch {
      setError("Couldn’t open that notification. Please try again.");
    }
  }

  return <>
    {error && <div
      className="fixed right-4 top-16 z-[100] flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-[12px] border border-[#f2c6c6] bg-[#fdeaea] px-3.5 py-2.5 text-[13px] font-medium text-[#b3363a] shadow-sm"
      role="alert"
      aria-live="polite"
    >
      <span className="min-w-0 flex-1">{error}</span>
      <button
        type="button"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-[#f8dede] focus-visible:outline-2 focus-visible:outline-[#b3363a]"
        aria-label="Dismiss notification error"
        onClick={() => setError("")}
      >
        <X size={17} aria-hidden="true"/>
      </button>
    </div>}
    <div className={`notification-center ${role} relative z-[35] shrink-0`} ref={containerRef}>
    <button
      ref={triggerRef}
      type="button"
      className="relative flex h-11 w-11 items-center justify-center rounded-full text-[#0f8d5d] hover:bg-[#f0f8f2] focus-visible:outline-2 focus-visible:outline-[#0f8d5d]"
      aria-label={`Notifications, ${unreadCount} unread`}
      aria-expanded={open}
      aria-controls="notification-center-panel"
      onClick={() => setOpen((value) => !value)}
    >
      <NotificationBellIcon/>{unreadCount > 0 && <b className="absolute -top-0.5 -right-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#d4535b] px-1 text-[11px] font-bold text-white ring-2 ring-white">{unreadCount > 9 ? "9+" : unreadCount}</b>}
    </button>
    {open && <section id="notification-center-panel" className="fixed left-3 right-3 top-[68px] z-40 flex max-h-[72vh] flex-col overflow-hidden rounded-[18px] border border-[#dfe9e2] bg-white shadow-xl md:absolute md:left-auto md:right-0 md:top-full md:mt-2 md:w-[380px]" role="dialog" aria-modal="false" aria-labelledby="notification-center-title">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[#eef2ef] px-4 py-3.5">
        <div className="min-w-0">
          <strong id="notification-center-title" className="block font-serif text-[18px] font-bold leading-tight text-[#132019]">Notifications</strong>
          <small className="mt-1 block text-[12px] text-[#5b6b62]">{unreadCount ? `${unreadCount} unread` : "All caught up"}</small>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" className="inline-flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-[12px] border border-[#bfe3cd] bg-[#f0f8f2] px-2.5 text-[12px] font-semibold text-[#0f8d5d] disabled:cursor-not-allowed disabled:opacity-45" disabled={busy || unreadCount === 0} onClick={() => void markAllRead()}><CheckCheck size={14}/>Mark all as read</button>
          <button type="button" className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-neutral-100 text-neutral-600" aria-label="Close notifications" onClick={() => closePanel(true)}><X size={17}/></button>
        </div>
      </header>
      <div className="min-h-0 flex-1 divide-y divide-[#eef2ef] overflow-y-auto">
        {notifications.length ? notifications.map((notification) => {
          const isRead = Boolean(notification.isRead || notification.read || notification.readAt);
          const action = notificationAction(notification.type);
          return <button
            type="button"
            key={notification.id}
            className={`flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition ${isRead ? "bg-white hover:bg-neutral-50" : "bg-[#f0f8f2]"}`}
            onClick={() => void selectNotification(notification)}
          >
            <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${notificationIconTileClass(notification.type)}`}><NotificationTypeIcon type={notification.type}/></span>
            <span className="min-w-0 flex-1">
              <strong className={`block break-words text-[13px] leading-snug ${isRead ? "font-normal text-[#5b6b62]" : "font-semibold text-[#132019]"}`}>{notification.title || notification.message}</strong>
              {notification.title && <span className={`mt-0.5 block break-words text-[13px] leading-snug ${isRead ? "font-normal text-[#5b6b62]" : "font-semibold text-[#132019]"}`}>{notification.message}</span>}
              {action && <span className="mt-1 block text-[12px] font-semibold text-[#0f8d5d]">{action}</span>}
              <time className="mt-1 block text-[12px] text-[#5b6b62]">{notificationTime(notification.createdAt)}</time>
            </span>
            {!isRead && <i className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[#0f8d5d]" aria-label="Unread"/>}
          </button>;
        }) : <div className="flex flex-col items-center justify-center px-4 py-8 text-center text-[#5b6b62]">
          <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-[#e6f7eb] text-[#0f8d5d]"><Bell size={20}/></span>
          <strong className="text-sm font-semibold">You&apos;re all caught up</strong>
          <small className="mt-1 text-xs">New activity will show up here.</small>
        </div>}
      </div>
      <footer className="shrink-0 border-t border-[#eef2ef] bg-white px-4 py-2.5 text-center">
        {confirmClear
          ? <div className="flex flex-wrap items-center justify-center gap-3 text-[12px]"><span className="text-[#5b6b62]">Clear all notifications?</span><button type="button" className="font-semibold text-[#5b6b62] hover:text-neutral-900" disabled={busy} onClick={() => setConfirmClear(false)}>Cancel</button><button type="button" className="font-semibold text-[#d4535b] disabled:opacity-45" disabled={busy} onClick={() => void clearAll()}>Clear</button></div>
          : <button type="button" className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[12px] font-semibold text-[#5b6b62] hover:text-[#d4535b] disabled:cursor-not-allowed disabled:opacity-45" disabled={!notifications.length || busy} onClick={() => setConfirmClear(true)}><Trash2 size={13}/>Clear all</button>}
      </footer>
    </section>}
    </div>
  </>;
}
