'use client';

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Eye, Flag, Pencil, Search, Sparkles, UserRound, X } from "lucide-react";
import "./flagged-question-manager.css";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";
import { flagBadgeLabel, getFlagBadgeStatus, type FlagBadgeStatus } from "@/lib/flagged-question-status";

type QuestionFields = {
  id: string;
  question: string;
  questionType: "MCQ" | "FBQ" | "TF";
  optionA: string | null;
  optionB: string | null;
  optionC: string | null;
  optionD: string | null;
  correctAnswer: string;
  explanation: string | null;
};

type Provider = "groq" | "openrouter" | "gemini";
type FlagAttempt = { provider: Provider; ok: boolean; error?: string | null };
type Reporter = {
  flagId: string;
  username: string;
  matriculationNumber: string;
  reason: string;
  status: string;
  createdAt: string;
};
type FlaggedQuestionRecord = {
  id: string;
  status: string;
  reason: string;
  createdAt: string;
  origin: "AI_ANALYZED" | "RAW_FALLBACK";
  aiProvider?: Provider | null;
  aiPriority?: number | null;
  attempts?: FlagAttempt[];
  aiProposal: Partial<QuestionFields> & { reasoning?: string | null; pdfCitation?: string | null } | null;
  questionId: QuestionFields | null;
  course: { id: string; code: string; title: string } | null;
  user: { id: string; username: string; matriculationNumber: string } | null;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
};
type FlaggedQuestionItem = FlaggedQuestionRecord & {
  displayStatus: FlagBadgeStatus;
  flagIds: string[];
  activeFlagIds: string[];
  reports: Reporter[];
  reportCount: number;
};
type FlaggedQuestionCounts = { pendingCount: number; dismissedCount: number; deletedCount: number };
type EditableQuestion = Omit<QuestionFields, "id">;
type SourceFilter = "all" | "ai" | "students";
type ConfirmAction = "approve" | "dismiss" | "delete";
type UndoState = { item: FlaggedQuestionItem; previousItems: FlaggedQuestionItem[]; timer: number };

function editableQuestion(question: QuestionFields): EditableQuestion {
  return {
    question: question.question,
    questionType: question.questionType,
    optionA: question.optionA ?? "",
    optionB: question.optionB ?? "",
    optionC: question.optionC ?? "",
    optionD: question.optionD ?? "",
    correctAnswer: question.correctAnswer,
    explanation: question.explanation ?? "",
  };
}

async function adminFlagRequest(url: string, options?: RequestInit) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) },
  });
  redirectOnAdminUnauthorized(response);
  const data = await response.json().catch(() => ({})) as { error?: string; [key: string]: unknown };
  if (!response.ok) throw new Error(data.error || "Could not complete the request.");
  return data;
}

function groupFlaggedQuestions(records: FlaggedQuestionRecord[]): FlaggedQuestionItem[] {
  const groups = new Map<string, FlaggedQuestionItem>();
  for (const record of records) {
    const isAiAudit = record.origin === "AI_ANALYZED";
    const key = isAiAudit || !record.questionId ? `single:${record.id}` : `student:${record.questionId.id}`;
    const report: Reporter = {
      flagId: record.id,
      username: record.user?.username ?? "Unknown student",
      matriculationNumber: record.user?.matriculationNumber ?? "Not available",
      reason: record.reason,
      status: record.status,
      createdAt: record.createdAt,
    };
    const existing = groups.get(key);
    if (!existing) {
      const reports = isAiAudit ? [] : [report];
      groups.set(key, {
        ...record,
        displayStatus: getFlagBadgeStatus(record.status, record.origin),
        flagIds: [record.id],
        activeFlagIds: getFlagBadgeStatus(record.status, record.origin) === "pending" ? [record.id] : [],
        reports,
        reportCount: reports.length,
      });
      continue;
    }

    existing.flagIds.push(record.id);
    if (!isAiAudit) {
      existing.reports.push(report);
      existing.reportCount = existing.reports.length;
    }
    if (new Date(record.createdAt).getTime() > new Date(existing.createdAt).getTime()) {
      existing.createdAt = record.createdAt;
      existing.status = record.status;
      existing.reason = record.reason;
      existing.user = record.user;
      existing.resolvedAt = record.resolvedAt;
      existing.resolvedBy = record.resolvedBy;
    }
  }

  return [...groups.values()].map((item) => {
    const pendingReports = item.reports.filter((report) => getFlagBadgeStatus(report.status, item.origin) === "pending");
    const latestReport = [...item.reports].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    const displayStatus = item.reports.length
      ? pendingReports.length ? "pending" : getFlagBadgeStatus(latestReport?.status ?? item.status, item.origin)
      : getFlagBadgeStatus(item.status, item.origin);
    return {
      ...item,
      displayStatus,
      activeFlagIds: item.reports.length ? pendingReports.map((report) => report.flagId) : item.activeFlagIds,
    };
  }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function providerPriority(provider: Provider, priority?: number | null) {
  if (priority === 1 || priority === 2 || priority === 3) return priority;
  return provider === "groq" ? 1 : provider === "openrouter" ? 2 : 3;
}

function ordinal(value: number) {
  return value === 1 ? "1st" : value === 2 ? "2nd" : "3rd";
}

function questionAnswer(item?: Partial<QuestionFields> | null) {
  if (!item?.correctAnswer) return "Not set";
  if (item.questionType === "FBQ") return item.correctAnswer;
  if (item.questionType === "TF") return item.correctAnswer === "A" ? "True" : item.correctAnswer === "B" ? "False" : item.correctAnswer;
  const option = item[`option${item.correctAnswer}` as "optionA" | "optionB" | "optionC" | "optionD"];
  return option ? `${item.correctAnswer} · ${option}` : item.correctAnswer;
}

function shortDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

export default function FlaggedQuestionManager({ onCountsChange }: { onCountsChange?: (counts: FlaggedQuestionCounts) => void }) {
  const [items, setItems] = useState<FlaggedQuestionItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditableQuestion | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [statusFilter, setStatusFilter] = useState<FlagBadgeStatus>("pending");
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(20);
  const [confirming, setConfirming] = useState<{ itemId: string; action: ConfirmAction } | null>(null);
  const [undo, setUndo] = useState<UndoState | null>(null);

  const refresh = useCallback(async () => {
    const data = await adminFlagRequest("/api/admin/flagged-questions");
    const records = Array.isArray(data.flaggedQuestions) ? data.flaggedQuestions as FlaggedQuestionRecord[] : [];
    setItems(groupFlaggedQuestions(records));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      refresh()
        .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : "Could not load flagged questions."))
        .finally(() => setLoading(false));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const counts = useMemo(() => ({
    pendingCount: items.filter((item) => item.displayStatus === "pending").length,
    dismissedCount: items.filter((item) => item.displayStatus === "dismissed").length,
    deletedCount: items.filter((item) => item.displayStatus === "deleted").length,
  }), [items]);

  useEffect(() => {
    if (!loading) onCountsChange?.(counts);
  }, [counts, loading, onCountsChange]);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const question = selected?.questionId ?? null;
  const isAiFlag = selected?.origin === "AI_ANALYZED";
  const isOpen = selected?.displayStatus === "pending";
  const selectedOriginalAnswer = questionAnswer(question);
  const selectedCorrectedAnswer = questionAnswer(selected?.aiProposal);
  const selectedQuestionChanged = Boolean(selected?.aiProposal?.question && selected.aiProposal.question !== question?.question);
  const selectedAnswerChanged = Boolean(selected?.aiProposal?.correctAnswer && selectedCorrectedAnswer !== selectedOriginalAnswer);

  useEffect(() => {
    if (!selectedId) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !pendingId) closeModal();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId, pendingId]);

  const sourceCounts = useMemo(() => ({
    all: items.length,
    ai: items.filter((item) => item.origin === "AI_ANALYZED").length,
    students: items.filter((item) => item.origin !== "AI_ANALYZED").length,
  }), [items]);
  const statusCounts = useMemo(() => ({
    pending: items.filter((item) => item.displayStatus === "pending").length,
    approved: items.filter((item) => item.displayStatus === "approved").length,
    dismissed: items.filter((item) => item.displayStatus === "dismissed").length,
    edited: items.filter((item) => item.displayStatus === "edited").length,
    deleted: items.filter((item) => item.displayStatus === "deleted").length,
  }), [items]);

  const filteredItems = useMemo(() => {
    const normalizedQuery = search.trim().toLowerCase();
    return items.filter((item) => {
      const isAiAudit = item.origin === "AI_ANALYZED";
      if (sourceFilter === "ai" && !isAiAudit) return false;
      if (sourceFilter === "students" && isAiAudit) return false;
      if (item.displayStatus !== statusFilter) return false;
      if (!normalizedQuery) return true;
      return [
        item.questionId?.question,
        item.course?.code,
        item.course?.title,
      ].some((value) => value?.toLowerCase().includes(normalizedQuery));
    });
  }, [items, search, sourceFilter, statusFilter]);
  const visibleItems = filteredItems.slice(0, visibleCount);
  const isDefaultPendingView = sourceFilter === "all" && statusFilter === "pending" && !search.trim();

  function openModal(item: FlaggedQuestionItem) {
    setSelectedId(item.id);
    setDraft(item.questionId ? editableQuestion(item.questionId) : null);
    setEditing(false);
    setConfirming(null);
    setError("");
  }

  function closeModal() {
    setSelectedId(null);
    setDraft(null);
    setEditing(false);
    setConfirming(null);
    setError("");
  }

  function startEditing() {
    if (!question) return;
    setDraft(editableQuestion(question));
    setEditing(true);
    setConfirming(null);
    setError("");
  }

  function setGroupStatus(item: FlaggedQuestionItem, status: FlagBadgeStatus, resolvedAt: string) {
    setItems((current) => current.map((entry) => {
      if (entry.id !== item.id) return entry;
      const updatedReports = entry.reports.map((report) => entry.activeFlagIds.includes(report.flagId)
        ? { ...report, status, createdAt: report.createdAt }
        : report);
      return {
        ...entry,
        status,
        displayStatus: status,
        activeFlagIds: [],
        reports: updatedReports,
        resolvedAt,
        resolvedBy: "Admin",
      };
    }));
  }

  async function applyResolution(item: FlaggedQuestionItem, action: "approve" | "dismiss" | "delete" | "update") {
    if (pendingId) return false;
    const ids = action === "delete"
      ? [item.id]
      : item.activeFlagIds.length ? item.activeFlagIds : [item.id];
    setPendingId(item.id);
    setError("");
    try {
      for (const id of ids) {
        const payload = action === "update"
          ? { id, action, ...draft }
          : { action };
        const url = action === "update"
          ? "/api/admin/flags/update"
          : `/api/admin/flagged-questions/${encodeURIComponent(id)}`;
        await adminFlagRequest(url, { method: "PATCH", body: JSON.stringify(payload) });
      }
      const resolvedAt = new Date().toISOString();
      const status: FlagBadgeStatus = action === "approve" ? "approved"
        : action === "dismiss" ? "dismissed"
          : action === "delete" ? "deleted" : "edited";
      setGroupStatus(item, status, resolvedAt);
      closeModal();
      setConfirming(null);
      try {
        await refresh();
      } catch {
        setError("The change was saved, but the queue could not be refreshed.");
      }
      return true;
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not resolve this flag.");
      try {
        await refresh();
      } catch {
        if (action === "dismiss") {
          setItems((current) => current.map((entry) => entry.id === item.id ? item : entry));
        }
      }
      return false;
    } finally {
      setPendingId(null);
    }
  }

  function queueDismiss(item: FlaggedQuestionItem) {
    const previousItems = items;
    setGroupStatus(item, "dismissed", new Date().toISOString());
    closeModal();
    setConfirming(null);
    const timer = window.setTimeout(() => {
      setUndo(null);
      void applyResolution(item, "dismiss");
    }, 5000);
    setUndo({ item, previousItems, timer });
  }

  function undoDismiss() {
    if (!undo) return;
    window.clearTimeout(undo.timer);
    setItems(undo.previousItems);
    setUndo(null);
  }

  function questionOptions(item: QuestionFields | Partial<QuestionFields>, editable = false) {
    const letters = item.questionType === "TF" ? ["A", "B"] as const : ["A", "B", "C", "D"] as const;
    return <div className="flagged-options">
      {letters.map((letter) => {
        const key = `option${letter}` as "optionA" | "optionB" | "optionC" | "optionD";
        const option = item[key] ?? "";
        const correct = item.correctAnswer === letter;
        if (editable) return <label className="flagged-edit-option" key={letter}>
          <span>Option {letter}</span>
          <input value={option} disabled={item.questionType === "TF"} onChange={(event) => setDraft((current) => current ? { ...current, [key]: event.target.value } : current)} />
        </label>;
        if (!option) return null;
        return <div className={correct ? "correct" : ""} key={letter}>
          <b>{letter}</b><span>{option}</span>{correct && <small>Correct answer</small>}
        </div>;
      })}
    </div>;
  }

  function answerField(item: QuestionFields | Partial<QuestionFields>, editable = false) {
    if (editable && draft) {
      if (item.questionType === "FBQ") return <label className="flagged-edit-field">Correct answer
        <input value={draft.correctAnswer} onChange={(event) => setDraft({ ...draft, correctAnswer: event.target.value })} />
      </label>;
      return <label className="flagged-edit-field">Correct answer
        <select value={draft.correctAnswer} onChange={(event) => setDraft({ ...draft, correctAnswer: event.target.value })}>
          {(item.questionType === "TF" ? [["A", "True"], ["B", "False"]] : [["A", "A"], ["B", "B"], ["C", "C"], ["D", "D"]]).map(([value, label]) =>
            <option key={value} value={value}>{label}</option>,
          )}
        </select>
      </label>;
    }
    return <div className="flagged-answer-key"><small>Correct answer</small><strong>{item.correctAnswer || "Not set"}</strong></div>;
  }

  const statusOptions: FlagBadgeStatus[] = ["pending", "approved", "dismissed", "edited", "deleted"];

  return <>
    <div className="flagged-page-intro">
      <span>ADMIN / FLAGGED QUESTIONS</span>
      <h2>Flagged questions</h2>
      <p>AI audit corrections and student reports in one queue.</p>
    </div>

    {error && !selected && <div className="admin-import-errors flagged-error" role="alert">{error}</div>}
    <div className="flagged-controls">
      <div className="flagged-source-tabs" role="tablist" aria-label="Flag source">
        {([
          ["all", "All", sourceCounts.all],
          ["ai", "AI audit", sourceCounts.ai],
          ["students", "Students", sourceCounts.students],
        ] as const).map(([key, label, count]) => <button
          type="button"
          role="tab"
          aria-selected={sourceFilter === key}
          className={sourceFilter === key ? "active" : ""}
          key={key}
          onClick={() => { setSourceFilter(key); setVisibleCount(20); }}
        >{label}<span>{count}</span></button>)}
      </div>
      <div className="flagged-status-scroll" aria-label="Filter by status">
        {statusOptions.map((status) => <button
          type="button"
          key={status}
          aria-pressed={statusFilter === status}
          className={statusFilter === status ? "active" : ""}
          onClick={() => { setStatusFilter(status); setVisibleCount(20); }}
        >{flagBadgeLabel(status)}<span>{statusCounts[status]}</span></button>)}
      </div>
      <label className="flagged-search">
        <Search size={17} aria-hidden="true"/>
        <input value={search} onChange={(event) => { setSearch(event.target.value); setVisibleCount(20); }} placeholder="Search question or course code" aria-label="Search question or course code"/>
        {search && <button type="button" aria-label="Clear search" onClick={() => { setSearch(""); setVisibleCount(20); }}><X size={16}/></button>}
      </label>
    </div>

    {loading ? <div className="admin-panel admin-empty">Loading flagged questions…</div>
      : error && !items.length ? null
      : !filteredItems.length && isDefaultPendingView && !error ? <div className="admin-panel flagged-empty"><span><Check size={19}/></span><strong>No pending flags. You&apos;re all caught up.</strong></div>
        : !filteredItems.length ? <div className="admin-panel flagged-empty"><strong>No flags match these filters</strong><button type="button" onClick={() => { setSourceFilter("all"); setStatusFilter("pending"); setSearch(""); setVisibleCount(20); }}>Clear filters</button></div>
          : <>
            <div className="flagged-question-grid">
              {visibleItems.map((item) => {
                const isAiAudit = item.origin === "AI_ANALYZED";
                const priority = item.aiProvider ? providerPriority(item.aiProvider, item.aiPriority) : null;
                const originalAnswer = questionAnswer(item.questionId);
                const correctedAnswer = questionAnswer(item.aiProposal);
                const questionChanged = Boolean(item.aiProposal?.question && item.aiProposal.question !== item.questionId?.question);
                const answerKeyChanged = Boolean(item.aiProposal?.correctAnswer && item.aiProposal.correctAnswer !== item.questionId?.correctAnswer);
                const answerChanged = Boolean(item.aiProposal?.correctAnswer && correctedAnswer !== originalAnswer);
                return <article className="admin-panel flagged-question-card" key={item.id}>
                  <button type="button" className="flagged-card-open" onClick={() => openModal(item)}>
                    <div className="flagged-card-heading">
                      <span className={`flagged-origin-badge ${isAiAudit ? "ai-analyzed" : "student-report"}`}>
                        {isAiAudit ? <Sparkles size={13} aria-hidden="true"/> : <Flag size={13} aria-hidden="true"/>}
                        {isAiAudit ? "AI audit" : "Student report"}
                      </span>
                      <span className={`flagged-status ${item.displayStatus}`}>{flagBadgeLabel(item.displayStatus)}</span>
                      <time>{shortDate(item.createdAt)}</time>
                    </div>
                    <h3>{item.questionId?.question ?? "Question no longer exists"}</h3>
                    <div className="flagged-course-line"><strong>{item.course?.code ?? "Unknown course"}</strong>{item.course?.title && <span> · {item.course.title}</span>}</div>
                    {isAiAudit ? <div className="flagged-ai-info">
                      <span className="flagged-ai-fix">{item.aiProposal
                        ? answerKeyChanged ? `AI fix: correct answer ${item.questionId?.correctAnswer ?? "—"} → ${item.aiProposal.correctAnswer}`
                          : questionChanged ? "AI fix: question wording corrected"
                            : answerChanged ? "AI fix: correct option text updated" : "AI fix: question details corrected"
                        : "AI audit is awaiting manual review."}</span>
                      <span className="flagged-provider-line">Audited by {item.aiProvider && priority
                        ? <><span className={`flagged-provider-chip ${item.aiProvider}`}><i/>{item.aiProvider === "openrouter" ? "OpenRouter" : item.aiProvider[0].toUpperCase() + item.aiProvider.slice(1)}</span><small className={priority > 1 ? "fallback" : ""}>{ordinal(priority)} priority{priority > 1 ? " · fallback" : ""}</small></>
                        : <span>AI</span>}
                      </span>
                    </div> : <div className="flagged-reporter-line">
                      <span><UserRound size={14} aria-hidden="true"/>Reported by {item.reports[0]?.username ?? item.user?.username ?? "Unknown student"}</span>
                      {item.reportCount > 1 && <small className="flagged-report-count">{item.reportCount} reports</small>}
                    </div>}
                    {item.displayStatus !== "pending" && <div className="flagged-resolved-meta">{item.resolvedAt && `Resolved ${shortDate(item.resolvedAt)}`}{item.resolvedBy && ` · ${item.resolvedBy}`}</div>}
                  </button>
                  <div className="flagged-card-actions">
                    {confirming?.itemId === item.id ? <div className="flagged-inline-confirm">
                      <strong>{confirming.action === "approve" ? "Approve this AI fix?" : "Dismiss this report?"}</strong>
                      <button type="button" onClick={() => setConfirming(null)}>Cancel</button>
                      <button type="button" className="confirm" disabled={pendingId !== null || undo !== null} onClick={() => confirming.action === "dismiss" ? queueDismiss(item) : void applyResolution(item, "approve")}>Confirm</button>
                    </div> : <>
                      <button type="button" className="flagged-review-action" onClick={() => openModal(item)}>Review</button>
                      {item.displayStatus === "pending" && (isAiAudit && item.aiProposal
                        ? <button type="button" className="flagged-approve-action" disabled={pendingId !== null || undo !== null} onClick={() => setConfirming({ itemId: item.id, action: "approve" })}><Check size={15}/>Approve fix</button>
                        : !isAiAudit ? <button type="button" className="flagged-dismiss-action" disabled={pendingId !== null || undo !== null} onClick={() => setConfirming({ itemId: item.id, action: "dismiss" })}>Dismiss</button>
                          : null)}
                    </>}
                  </div>
                </article>;
              })}
            </div>
            {visibleCount < filteredItems.length && <button type="button" className="flagged-load-more" onClick={() => setVisibleCount((count) => count + 20)}>Load more</button>}
          </>}

    {undo && <div className="flagged-undo-toast" role="status">Report dismissed. <button type="button" onClick={undoDismiss}>Undo</button></div>}

    {selected && <div className="flagged-modal-backdrop" onMouseDown={(event) => { if (!pendingId && event.target === event.currentTarget) closeModal(); }}>
      <section className="flagged-modal flagged-review-modal" role="dialog" aria-modal="true" aria-labelledby="flagged-detail-title">
        <header className="flagged-modal-header">
          <div className="flagged-modal-heading">
            <div className="flagged-card-heading">
              <span className={`flagged-origin-badge ${isAiFlag ? "ai-analyzed" : "student-report"}`}>
                {isAiFlag ? <Sparkles size={13} aria-hidden="true"/> : <Flag size={13} aria-hidden="true"/>}
                {isAiFlag ? "AI audit" : "Student report"}
              </span>
              <span className={`flagged-status ${selected.displayStatus}`}>{flagBadgeLabel(selected.displayStatus)}</span>
              <time>{new Date(selected.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })}</time>
            </div>
            <h2>Flagged question details</h2>
          </div>
          <div className="flagged-modal-header-actions">
            {isOpen && question && <button type="button" className="flagged-edit-button" onClick={editing ? () => setEditing(false) : startEditing} disabled={pendingId !== null}>
              {editing ? <Eye size={16} aria-hidden="true"/> : <Pencil size={15} aria-hidden="true"/>}{editing ? "View" : "Edit"}
            </button>}
            <button type="button" className="flagged-modal-close" aria-label="Close question details" disabled={pendingId !== null} onClick={closeModal}><X size={17}/></button>
          </div>
        </header>

        {question ? <article className="review-card flagged-review-card">
          <div className="review-card-top"><span>QUESTION · {question.questionType}</span><strong>{editing ? "Editing" : "Original question"}</strong></div>
          {editing && draft
            ? <label className="flagged-edit-field flagged-edit-question">Question statement<textarea id="flagged-detail-title" rows={3} value={draft.question} onChange={(event) => setDraft({ ...draft, question: event.target.value })}/></label>
            : <h2 id="flagged-detail-title">{question.question}</h2>}
          {question.questionType !== "FBQ" && questionOptions(editing && draft ? draft : question, editing)}
          {(editing || question.questionType === "FBQ") && answerField(editing && draft ? draft : question, editing)}
          {editing && draft
            ? <label className="flagged-edit-field">Explanation<textarea rows={3} value={draft.explanation ?? ""} onChange={(event) => setDraft({ ...draft, explanation: event.target.value })}/></label>
            : question.explanation && <div className="review-explanation"><span className="icon">✎</span><div><small>Explanation</small><p>{question.explanation}</p></div></div>}
        </article> : <p id="flagged-detail-title" className="flagged-modal-meta">Question no longer exists.</p>}

        {isAiFlag && selected.aiProposal && question && <section className="flagged-proposal">
          <div className="review-card-top"><span>AI AUDIT DETAILS</span></div>
          <div className="flagged-ai-comparison">
            <section><small>Original</small><p>{question.question}</p><strong>Correct answer: {selectedOriginalAnswer}</strong></section>
            <section><small>AI correction</small><p>{selectedQuestionChanged ? <mark>{selected.aiProposal.question ?? question.question}</mark> : selected.aiProposal.question ?? question.question}</p><strong className={selectedAnswerChanged ? "changed" : ""}>Correct answer: {selectedCorrectedAnswer}</strong></section>
          </div>
          {selected.aiProposal.reasoning && <div className="flagged-ai-detail"><small>Reasoning</small><p>{selected.aiProposal.reasoning}</p></div>}
          {selected.aiProposal.pdfCitation && <blockquote className="flagged-ai-citation"><small>PDF citation</small><p>“{selected.aiProposal.pdfCitation}”</p></blockquote>}
          {selected.attempts && selected.attempts.length > 0 && <div className="flagged-attempts"><small>Provider attempts</small>{selected.attempts.map((attempt, index) => <span key={`${attempt.provider}-${index}`} className={attempt.ok ? "ok" : "failed"}>{attempt.provider} · {attempt.ok ? "success" : attempt.error ?? "failed"}</span>)}</div>}
        </section>}

        {!isAiFlag && <section className="flagged-student-report">
          <h3>Student reports {selected.reportCount > 1 && <span className="flagged-report-count">{selected.reportCount} reports</span>}</h3>
          {selected.reports.map((report) => <div className="flagged-reporter-detail" key={report.flagId}>
            <div><UserRound size={15} aria-hidden="true"/><strong>{report.username}</strong></div>
            <span><small>Matriculation number</small><strong>{report.matriculationNumber}</strong></span>
            <p>{report.reason || "No reason provided."}</p>
          </div>)}
        </section>}

        {error && <p className="flagged-error-message" role="alert">{error}</p>}
        <footer className="flagged-modal-actions">
          {editing
            ? <>
              <button type="button" className="flagged-dismiss-button" disabled={pendingId !== null} onClick={() => { setEditing(false); setDraft(question ? editableQuestion(question) : null); }}>Cancel</button>
              <button type="button" className="flagged-update-button" disabled={pendingId !== null || !draft} onClick={() => void applyResolution(selected, "update")}>{pendingId === selected.id ? "Saving…" : "Save edit"}</button>
            </>
            : confirming?.itemId === selected.id
              ? <div className="flagged-modal-confirm"><strong>{confirming.action === "approve" ? "Approve this AI fix?" : confirming.action === "delete" ? "Delete this question and its reports?" : "Dismiss this report?"}</strong><button type="button" disabled={pendingId !== null} onClick={() => setConfirming(null)}>Cancel</button><button type="button" className="confirm" disabled={pendingId !== null || undo !== null} onClick={() => {
                const action = confirming.action;
                setConfirming(null);
                if (action === "dismiss") queueDismiss(selected);
                else void applyResolution(selected, action);
              }}>Confirm</button></div>
              : isOpen && isAiFlag
                ? <>
                  <button type="button" className="flagged-dismiss-button" disabled={pendingId !== null || undo !== null} onClick={() => setConfirming({ itemId: selected.id, action: "dismiss" })}>Dismiss</button>
                  <button type="button" className="flagged-edit-footer-action" disabled={pendingId !== null} onClick={startEditing}>Edit</button>
                  <button type="button" className="flagged-approve-button" disabled={pendingId !== null || undo !== null || !selected.aiProposal} onClick={() => setConfirming({ itemId: selected.id, action: "approve" })}><Check size={15}/>Approve fix</button>
                </>
                : isOpen
                  ? <>
                    <button type="button" className="flagged-dismiss-button" disabled={pendingId !== null || undo !== null} onClick={() => setConfirming({ itemId: selected.id, action: "dismiss" })}>Dismiss</button>
                    <button type="button" className="flagged-edit-footer-action" disabled={pendingId !== null} onClick={startEditing}>Edit</button>
                    <button type="button" className="flagged-delete-button" disabled={pendingId !== null || undo !== null} onClick={() => setConfirming({ itemId: selected.id, action: "delete" })}>Delete</button>
                  </>
                  : <div className="flagged-resolved-modal-meta">{selected.resolvedAt && `Resolved ${new Date(selected.resolvedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`}{selected.resolvedBy && ` · ${selected.resolvedBy}`}</div>}
        </footer>
      </section>
    </div>}
  </>;
}
