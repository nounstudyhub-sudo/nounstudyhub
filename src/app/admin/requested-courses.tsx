"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Search,
  Users,
  X,
} from "lucide-react";
import {
  canonicalCourseRequestCode,
  courseRequestTitleMatches,
  normalizeCourseRequestCode,
  normalizeCourseRequestTitle,
} from "@/lib/course-request-validation";
import styles from "./requested-courses.module.css";

export type AdminCourseRequest = {
  id: string;
  requestText: string;
  courseCode?: string | null;
  courseTitle?: string | null;
  status: string;
  createdAt: string;
  userId: string;
  supportersCount?: number;
  supporterCount?: number;
  similar?: { courseId: string; code: string; title: string } | null;
  createdCourseId?: string | null;
  courseId?: string | null;
  decisionBy?: string | null;
  decisionAt?: string | null;
  declineReason?: string | null;
  declineNote?: string | null;
};

export type AdminCourseRequestItem = {
  request: AdminCourseRequest;
  user: { username: string };
};

type CourseOption = { id: string; code: string; title: string };
type DecisionInput = {
  status: "Approved" | "Declined";
  code?: string;
  title?: string;
  reasonCode?: string;
  note?: string;
};

const reasons = ["Already in the library", "Title is incomplete", "Not an NOU course", "Other"] as const;
type Filter = "Pending" | "Approved" | "Declined" | "All";

function requestDetails(request: AdminCourseRequest) {
  const parsed = request.requestText.match(/^([A-Z0-9_]{3,12})\s+(.+)$/i);
  return {
    code: request.courseCode?.trim() || parsed?.[1] || "",
    title: request.courseTitle?.trim() || parsed?.[2] || request.requestText,
  };
}

function formatRequestDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "recently";
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "today";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function statusKey(status: string) {
  const normalized = status.toLowerCase();
  return normalized === "approved" || normalized === "declined" ? normalized : "pending";
}

function courseSimilarity(course: CourseOption, code: string, title: string) {
  const requestedBase = canonicalCourseRequestCode(code);
  return (requestedBase && canonicalCourseRequestCode(course.code) === requestedBase)
    || courseRequestTitleMatches(course.title, title);
}

export default function AdminRequestedCourses({
  requests,
  courses,
  loading,
  error,
  onRetry,
  onDecision,
}: {
  requests: AdminCourseRequestItem[];
  courses: CourseOption[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  onDecision: (id: string, input: DecisionInput) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("Pending");
  const [visibleCount, setVisibleCount] = useState(20);
  const [sheet, setSheet] = useState<"approve" | "decline" | null>(null);
  const [selected, setSelected] = useState<AdminCourseRequestItem | null>(null);
  const [courseCode, setCourseCode] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  const [toast, setToast] = useState("");
  const openerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => ({
    Pending: requests.filter((item) => statusKey(item.request.status) === "pending").length,
    Approved: requests.filter((item) => statusKey(item.request.status) === "approved").length,
    Declined: requests.filter((item) => statusKey(item.request.status) === "declined").length,
    All: requests.length,
  }), [requests]);

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const matching = requests.filter((item) => {
      const { code, title } = requestDetails(item.request);
      const matchesStatus = filter === "All" || statusKey(item.request.status) === filter.toLowerCase();
      const matchesQuery = !normalizedQuery
        || `${code} ${title} ${item.user.username}`.toLocaleLowerCase().includes(normalizedQuery);
      return matchesStatus && matchesQuery;
    });
    if (filter === "All") {
      return [
        ...matching.filter((item) => statusKey(item.request.status) === "pending"),
        ...matching.filter((item) => statusKey(item.request.status) !== "pending"),
      ];
    }
    return matching;
  }, [filter, query, requests]);

  const visible = filtered.slice(0, visibleCount);
  const pending = visible.filter((item) => statusKey(item.request.status) === "pending");
  const resolved = visible.filter((item) => statusKey(item.request.status) !== "pending");

  const similarForDraft = useMemo(() => {
    const normalizedCode = normalizeCourseRequestCode(courseCode);
    const normalizedTitle = normalizeCourseRequestTitle(courseTitle);
    return courses.find((course) => course.code.trim().toUpperCase() === normalizedCode)
      ?? courses.find((course) => courseSimilarity(course, normalizedCode, normalizedTitle))
      ?? null;
  }, [courseCode, courseTitle, courses]);
  const exactMatch = useMemo(() => {
    const code = normalizeCourseRequestCode(courseCode);
    return code ? courses.find((course) => course.code.trim().toUpperCase() === code) ?? null : null;
  }, [courseCode, courses]);
  const validDraft = /^[A-Z0-9_]{3,12}$/.test(normalizeCourseRequestCode(courseCode))
    && normalizeCourseRequestTitle(courseTitle).length >= 3
    && normalizeCourseRequestTitle(courseTitle).length <= 120;

  const requestClose = useCallback(() => {
    if (saving) return;
    if (sheet === "decline" && note.trim() && !window.confirm("Discard your note and close this sheet?")) return;
    setSheet(null);
    setActionError("");
    window.setTimeout(() => openerRef.current?.focus(), 0);
  }, [note, saving, sheet]);

  useEffect(() => {
    if (!sheet) return;
    const dialog = dialogRef.current;
    const first = dialog?.querySelector<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    );
    first?.focus();
  }, [sheet]);

  useEffect(() => {
    if (!sheet) return;
    const dialog = dialogRef.current;
    const focusable = () => dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ) ?? [];
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
      }
      if (event.key !== "Tab") return;
      const elements = focusable();
      if (!elements.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [requestClose, sheet]);

  function openApprove(item: AdminCourseRequestItem, opener: HTMLElement) {
    openerRef.current = opener;
    setSelected(item);
    const details = requestDetails(item.request);
    setCourseCode(details.code.toUpperCase().replace(/\s+/g, ""));
    setCourseTitle(details.title);
    setActionError("");
    setSheet("approve");
  }

  function openDecline(item: AdminCourseRequestItem, opener: HTMLElement, presetReason = "", presetNote = "") {
    openerRef.current = opener;
    setSelected(item);
    setReason(presetReason);
    setNote(presetNote);
    setActionError("");
    setSheet("decline");
  }

  function selectReason(value: string) {
    setReason(value);
    if (value !== reasons[0]) return;
    const candidate = selected ? requestDetails(selected.request) : { code: "", title: "" };
    const match = courses.find((course) => courseSimilarity(course, candidate.code, candidate.title));
    if (match) setNote(`This course is already available as ${match.code} · ${match.title}.`);
  }

  async function submitDecision(input: DecisionInput) {
    if (!selected || saving) return;
    setSaving(true);
    setActionError("");
    try {
      await onDecision(selected.request.id, input);
      setSheet(null);
      setToast(input.status === "Approved" ? "Course added. Students notified." : "Request declined.");
      window.setTimeout(() => setToast(""), 3200);
      window.setTimeout(() => openerRef.current?.focus(), 0);
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "The request could not be updated. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return <section className={styles.page}>
    <header className={styles.intro}>
      <h2>Requested courses</h2>
      <p className={styles.subtitle}>Listen to what students want to study next.</p>
    </header>

    <div className={styles.summary} aria-label="Course request counts" aria-live="polite">
      {(["Pending", "Approved", "Declined"] as const).map((label) => <div key={label} className={`${styles.stat} ${styles[`stat${label}`]}`}>
        <span>{label}</span><strong>{counts[label]}</strong>
      </div>)}
    </div>

    <label className={styles.search}>
      <Search size={18} aria-hidden="true"/>
      <input value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(20); }} placeholder="Search code, title or student" aria-label="Search code, title or student"/>
      {query && <button type="button" onClick={() => { setQuery(""); setVisibleCount(20); }} aria-label="Clear search"><X size={17}/></button>}
    </label>

    <div className={styles.filters} role="tablist" aria-label="Filter course requests">
      {(["All", "Pending", "Approved", "Declined"] as const).map((value) => <button
        type="button"
        role="tab"
        aria-selected={filter === value}
        className={filter === value ? styles.filterSelected : ""}
        key={value}
        onClick={() => { setFilter(value); setVisibleCount(20); }}
      >{value} {counts[value]}</button>)}
    </div>

    <div className={styles.list} aria-live="polite">
      {loading ? <div className={styles.skeletons} role="status" aria-label="Loading requests">
        {[1, 2, 3].map((item) => <div className={styles.skeleton} key={item}><span/><span/><span/></div>)}
      </div> : error ? <div className={styles.empty} role="alert">
        <p>{error}</p><button type="button" onClick={onRetry}>Retry</button>
      </div> : filtered.length === 0 ? <div className={styles.empty}>
        {query ? <>
          <strong>No requests match your search</strong>
          <button type="button" className={styles.textButton} onClick={() => { setQuery(""); setVisibleCount(20); }}>Clear search</button>
        </> : filter === "Pending" ? <>
          <span className={styles.emptyIcon}><CheckCircle2 size={22} aria-hidden="true"/></span>
          <strong>You&apos;re all caught up</strong>
          <p>New course requests will appear here.</p>
        </> : <strong>No {filter.toLowerCase()} requests.</strong>}
      </div> : <>
        {pending.map((item) => <RequestCard
          item={item}
          courses={courses}
          key={item.request.id}
          onApprove={(opener) => openApprove(item, opener)}
          onDecline={(opener) => openDecline(item, opener)}
        />)}
        {filter === "All" && resolved.length > 0 && <p className={styles.recentLabel}>RECENTLY RESOLVED</p>}
        {resolved.map((item) => <RequestCard
          item={item}
          courses={courses}
          key={item.request.id}
          onApprove={(opener) => openApprove(item, opener)}
          onDecline={(opener) => openDecline(item, opener)}
        />)}
        {filtered.length > visibleCount && <button type="button" className={styles.loadMore} onClick={() => setVisibleCount((count) => count + 20)}>Load more</button>}
      </>}
    </div>

    {toast && <div className={styles.toast} role="status" aria-live="polite">{toast}</div>}

    {sheet && selected && <div className={styles.overlay} onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
      <div className={styles.sheet} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="request-sheet-title">
        <div className={styles.dragHandle} aria-hidden="true"/>
        {sheet === "approve" ? <>
          <h3 id="request-sheet-title">Approve course</h3>
          {(() => {
            const count = Math.max(1, selected.request.supporterCount ?? selected.request.supportersCount ?? 1);
            return <p className={styles.sheetDescription}>Requested by {selected.user.username}{count > 1 ? ` and ${count - 1} ${count - 1 === 1 ? "other" : "others"}` : ""}. Check the details before adding it.</p>;
          })()}
          <div className={styles.sheetCard}>
            <label>Course code<input value={courseCode} maxLength={14} onChange={(event) => setCourseCode(event.target.value.toUpperCase().replace(/\s+/g, ""))} autoComplete="off"/></label>
            <label>Course title<input value={courseTitle} maxLength={120} onChange={(event) => setCourseTitle(event.target.value.replace(/\s+/g, " "))} autoComplete="off"/></label>
            {exactMatch ? <div className={styles.matchError} role="status">
              <span>This code already exists: {exactMatch.code}</span>
              <button type="button" onClick={(event) => {
                const match = exactMatch;
                openDecline(selected, event.currentTarget, reasons[0], `This course is already available as ${match.code} · ${match.title}.`);
              }}>Decline as duplicate</button>
            </div> : similarForDraft ? <p className={styles.matchWarning}><AlertTriangle size={15} aria-hidden="true"/> Similar course exists: {similarForDraft.code} · {similarForDraft.title}</p>
              : <p className={styles.matchSuccess}><CheckCircle2 size={15} aria-hidden="true"/> No course with this code exists yet.</p>}
          </div>
          <p className={styles.mutedNote}>The students who asked and everyone else will be notified as usual.</p>
          {actionError && <p className={styles.actionError} role="alert">{actionError}</p>}
          <div className={styles.sheetActions}>
            <button type="button" className={styles.cancelButton} disabled={saving} onClick={requestClose}>Cancel</button>
            <button type="button" className={styles.approveButton} disabled={saving || !validDraft || Boolean(exactMatch)} onClick={() => void submitDecision({ status: "Approved", code: normalizeCourseRequestCode(courseCode), title: normalizeCourseRequestTitle(courseTitle) })}>
              {saving ? <LoaderCircle size={17} className={styles.spinner} aria-hidden="true"/> : <Check size={17} aria-hidden="true"/>}{saving ? "Adding…" : "Approve and add"}
            </button>
          </div>
        </> : <>
          {(() => {
            const { code, title } = requestDetails(selected.request);
            return <>
              <h3 id="request-sheet-title">Decline request</h3>
              <p className={styles.sheetDescription}>{code ? `${code} · ` : ""}{title}. The student will see your reason.</p>
            </>;
          })()}
          <div className={styles.sheetCard}>
            <strong className={styles.fieldHeading}>Reason</strong>
            <div className={styles.reasonChips}>
              {reasons.map((value) => <button type="button" key={value} aria-pressed={reason === value} className={reason === value ? styles.reasonSelected : ""} onClick={() => selectReason(value)}>{value}</button>)}
            </div>
            <label>Note to the student (optional)<textarea value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} rows={3}/></label>
            <span className={styles.counter}>{note.length}/200</span>
          </div>
          {actionError && <p className={styles.actionError} role="alert">{actionError}</p>}
          <div className={styles.sheetActions}>
            <button type="button" className={styles.cancelButton} disabled={saving} onClick={requestClose}>Cancel</button>
            <button type="button" className={styles.declineButton} disabled={saving || !reason} onClick={() => void submitDecision({ status: "Declined", reasonCode: reason, note: note.trim() })}>
              {saving ? <LoaderCircle size={17} className={styles.spinner} aria-hidden="true"/> : <X size={17} aria-hidden="true"/>}{saving ? "Declining…" : "Decline request"}
            </button>
          </div>
        </>}
      </div>
    </div>}
  </section>;
}

function RequestCard({
  item,
  courses,
  onApprove,
  onDecline,
}: {
  item: AdminCourseRequestItem;
  courses: CourseOption[];
  onApprove: (opener: HTMLElement) => void;
  onDecline: (opener: HTMLElement) => void;
}) {
  const { request } = item;
  const { code, title } = requestDetails(request);
  const status = statusKey(request.status);
  const studentCount = request.supporterCount ?? (request.supportersCount !== undefined ? request.supportersCount + 1 : 0);
  const similar: { courseId?: string; id?: string; code: string; title: string } | null =
    request.similar ?? courses.find((course) => courseSimilarity(course, code, title)) ?? null;
  const courseId = request.createdCourseId ?? request.courseId;
  return <article id={`admin-request-${request.id}`} className={`${styles.card} ${status === "pending" ? styles.pendingCard : ""}`}>
    <div className={styles.cardTop}>
      <div className={styles.courseTitle}>
        {code && <span className={styles.courseCode}>{code}</span>}
        <h3>{title}</h3>
      </div>
      <span className={`${styles.status} ${styles[`status${status[0].toUpperCase()}${status.slice(1)}`]}`}>
        {status === "pending" ? <Clock3 size={14} aria-hidden="true"/> : status === "approved" ? <Check size={14} aria-hidden="true"/> : <X size={14} aria-hidden="true"/>}
        {status === "pending" ? "Pending" : status === "approved" ? "Approved" : "Declined"}
      </span>
    </div>
    <div className={styles.meta}>
      <span><Users size={14} aria-hidden="true"/>{item.user.username} · {formatRequestDate(request.createdAt)}</span>
      {studentCount > 1 && <span className={styles.supporters}><Users size={13} aria-hidden="true"/>{studentCount} students asked</span>}
    </div>
    {status === "pending" && similar && <p className={styles.similar}>
      <AlertTriangle size={15} aria-hidden="true"/>
      <span>A similar course already exists: {similar.courseId || similar.id
        ? <Link href={`/courses/${similar.courseId ?? similar.id}`}>{similar.code} · {similar.title}</Link>
        : <strong>{similar.code} · {similar.title}</strong>}</span>
    </p>}
    {status === "pending" ? <div className={styles.cardActions}>
      <button type="button" className={styles.approveButton} onClick={(event) => onApprove(event.currentTarget)}><Check size={16} aria-hidden="true"/>Approve</button>
      <button type="button" className={styles.declineOutline} onClick={(event) => onDecline(event.currentTarget)}><X size={16} aria-hidden="true"/>Decline</button>
    </div> : <div className={styles.outcome}>
      <span>{item.user.username} · {formatRequestDate(request.decisionAt ?? request.createdAt)}{request.decisionBy ? ` · ${status} by ${request.decisionBy}` : ` · ${status}`}</span>
      {status === "approved" && courseId && <Link href={`/courses/${courseId}`}>View course →</Link>}
      {status === "declined" && request.declineReason && <span className={styles.declineReason}>Reason: {request.declineReason}{request.declineNote ? ` — ${request.declineNote}` : ""}</span>}
    </div>}
  </article>;
}
