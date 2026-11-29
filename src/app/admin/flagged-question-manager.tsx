'use client';

import { useCallback, useEffect, useState } from "react";
import { Pencil, X } from "lucide-react";
import "./flagged-question-manager.css";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";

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

type FlaggedQuestionItem = {
  id: string;
  status: string;
  reason: string;
  createdAt: string;
  origin: "AI_ANALYZED" | "RAW_FALLBACK";
  aiProvider: "gemini" | "openrouter" | null;
  aiProposal: Partial<QuestionFields> & { reasoning?: string | null; pdfCitation?: string | null } | null;
  questionId: QuestionFields | null;
  course: { id: string; code: string; title: string } | null;
  user: { id: string; username: string; matriculationNumber: string } | null;
};

type FlaggedQuestionCounts = { pendingCount: number; dismissedCount: number; deletedCount: number };
type EditableQuestion = Omit<QuestionFields, "id">;

const activeStatuses = new Set(["pending", "raw_student_flag", "ready_for_approval"]);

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

export default function FlaggedQuestionManager({ onCountsChange }: { onCountsChange?: (counts: FlaggedQuestionCounts) => void }) {
  const [items, setItems] = useState<FlaggedQuestionItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditableQuestion | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const data = await adminFlagRequest("/api/admin/flagged-questions");
    const flaggedQuestions = Array.isArray(data.flaggedQuestions) ? data.flaggedQuestions as FlaggedQuestionItem[] : [];
    setItems(flaggedQuestions);
    onCountsChange?.({
      pendingCount: Number(data.pendingCount) || 0,
      dismissedCount: Number(data.dismissedCount) || 0,
      deletedCount: Number(data.deletedCount) || 0,
    });
  }, [onCountsChange]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      refresh()
        .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : "Could not load flagged questions."))
        .finally(() => setLoading(false));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const question = selected?.questionId ?? null;
  const isAiFlag = Boolean(selected && selected.origin === "AI_ANALYZED" && selected.aiProposal);
  const isOpen = Boolean(selected && activeStatuses.has(selected.status));

  useEffect(() => {
    if (!selectedId) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !pendingId) closeModal();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId, pendingId]);

  function openModal(item: FlaggedQuestionItem) {
    setSelectedId(item.id);
    setDraft(item.questionId ? editableQuestion(item.questionId) : null);
    setEditing(false);
    setError("");
  }

  function closeModal() {
    setSelectedId(null);
    setDraft(null);
    setEditing(false);
    setError("");
  }

  function startEditing() {
    if (!question) return;
    setDraft(editableQuestion(question));
    setEditing(true);
    setError("");
  }

  async function resolve(item: FlaggedQuestionItem, action: "approve" | "reject" | "dismiss" | "delete" | "update") {
    if (pendingId || !item.questionId) return;
    setPendingId(item.id);
    setError("");
    try {
      const payload = action === "update" ? { id: item.id, action, ...draft } : { action };
      const url = action === "update"
        ? "/api/admin/flags/update"
        : `/api/admin/flagged-questions/${encodeURIComponent(item.id)}`;
      await adminFlagRequest(url, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      closeModal();
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not resolve this flag.");
    } finally {
      setPendingId(null);
    }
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
    const answer = item.questionType === "TF"
      ? item.correctAnswer === "A" ? "True" : item.correctAnswer === "B" ? "False" : item.correctAnswer
      : item.correctAnswer;
    return <div className="flagged-answer-key"><small>Correct answer</small><strong>{answer || "Not set"}</strong></div>;
  }

  return <>
    <div className="admin-section-intro">
      <div><h2>Flagged questions</h2><p>Review AI-audited corrections and raw student reports in one queue.</p></div>
    </div>

    {error && !selected && <div className="admin-import-errors flagged-error" role="alert">{error}</div>}
    {loading ? <div className="admin-panel admin-empty">Loading flagged questions…</div> : items.length ? <div className="flagged-question-grid">
      {items.map((item) => {
        const aiAnalyzed = item.origin === "AI_ANALYZED" && Boolean(item.aiProposal);
        return <button type="button" className="admin-panel flagged-question-card" key={item.id} onClick={() => openModal(item)}>
        <div className="flagged-card-heading"><span className={`flagged-origin-badge ${aiAnalyzed ? "ai-analyzed" : "raw-fallback"}`}>{aiAnalyzed ? "AI Analyzed" : "Raw Student Flag"}</span><span className={`flagged-status ${item.status}`}>{item.status.replaceAll("_", " ")}</span><small>{new Date(item.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</small></div>
        <h3>{item.questionId?.question ?? "Question no longer exists"}</h3>
        <div className="flagged-card-meta">
          <span><strong>{item.course?.code ?? "Unknown course"}</strong>{item.course?.title ? ` · ${item.course.title}` : ""}</span>
          <span>{item.user?.username ? `Reported by ${item.user.username}` : "AI-audited question"}</span>
        </div>
      </button>;
      })}
    </div> : <div className="admin-panel admin-empty">No flagged questions have been submitted.</div>}

    {selected && <div className="flagged-modal-backdrop" onMouseDown={(event) => { if (!pendingId && event.target === event.currentTarget) closeModal(); }}>
      <section className="flagged-modal flagged-review-modal" role="dialog" aria-modal="true" aria-labelledby="flagged-detail-title">
        <header className="flagged-modal-header">
          <div className="flagged-card-heading"><span className={`flagged-origin-badge ${isAiFlag ? "ai-analyzed" : "raw-fallback"}`}>{isAiFlag ? "AI Analyzed" : "Raw Student Flag"}</span><span className={`flagged-status ${selected.status}`}>{selected.status.replaceAll("_", " ")}</span><small>{new Date(selected.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })}</small></div>
          <div className="flagged-modal-header-actions">
            {isOpen && question && <button type="button" className="flagged-edit-button" onClick={editing ? () => setEditing(false) : startEditing} disabled={pendingId !== null}>
              <Pencil size={15} aria-hidden="true"/>{editing ? "View" : "Edit"}
            </button>}
            <button type="button" className="flagged-modal-close" aria-label="Close question details" disabled={pendingId !== null} onClick={closeModal}><X size={17}/></button>
          </div>
        </header>
        {question ? <article className="review-card flagged-review-card">
          <div className="review-card-top"><span>QUESTION · {question.questionType}</span><strong>{editing ? "Editing" : "Question details"}</strong></div>
          {editing && draft
            ? <label className="flagged-edit-field flagged-edit-question">Question statement<textarea id="flagged-detail-title" rows={3} value={draft.question} onChange={(event) => setDraft({ ...draft, question: event.target.value })}/></label>
            : <h2 id="flagged-detail-title">{question.question}</h2>}
          {question.questionType !== "FBQ" && questionOptions(editing && draft ? draft : question, editing)}
          {answerField(editing && draft ? draft : question, editing)}
          {editing && draft
            ? <label className="flagged-edit-field">Explanation<textarea rows={3} value={draft.explanation ?? ""} onChange={(event) => setDraft({ ...draft, explanation: event.target.value })}/></label>
            : question.explanation && <div className="review-explanation"><span className="icon">✎</span><div><small>Explanation</small><p>{question.explanation}</p></div></div>}
        </article> : <p id="flagged-detail-title" className="flagged-modal-meta">Question no longer exists.</p>}

        {isAiFlag && selected.aiProposal && <section className="flagged-proposal">
          <div className="review-card-top"><span>AI PROPOSED CORRECTION{selected.aiProvider ? ` · ${selected.aiProvider}` : ""}</span></div>
          <h3>{selected.aiProposal.question || question?.question}</h3>
          {selected.aiProposal.questionType !== "FBQ" && questionOptions(selected.aiProposal)}
          {answerField(selected.aiProposal)}
          {selected.aiProposal.reasoning && <div className="flagged-ai-detail"><small>Reasoning</small><p>{selected.aiProposal.reasoning}</p></div>}
          {selected.aiProposal.pdfCitation && <blockquote className="flagged-ai-citation"><small>PDF citation</small><p>“{selected.aiProposal.pdfCitation}”</p></blockquote>}
        </section>}

        {!isAiFlag && <section className="flagged-student-report">
          <h3>Student report</h3>
          <p>{selected.reason || "No reason provided."}</p>
          <div className="flagged-student-details">
            <span><small>Reported by</small><strong>{selected.user?.username ?? "Unknown student"}</strong></span>
            <span><small>Matriculation number</small><strong>{selected.user?.matriculationNumber ?? "Not available"}</strong></span>
          </div>
        </section>}

        {error && <p className="flagged-error-message" role="alert">{error}</p>}
        <footer className="flagged-modal-actions">
          {editing
            ? <>
              <button type="button" className="flagged-dismiss-button" disabled={pendingId !== null} onClick={() => { setEditing(false); setDraft(question ? editableQuestion(question) : null); }}>Cancel</button>
              <button type="button" className="flagged-update-button" disabled={pendingId !== null || !draft} onClick={() => void resolve(selected, "update")}>{pendingId === selected.id ? "Saving…" : "Update"}</button>
            </>
            : isAiFlag
              ? <>
                <button type="button" className="flagged-dismiss-button flagged-reject-button" disabled={pendingId !== null || !isOpen} onClick={() => void resolve(selected, "reject")}>{pendingId === selected.id ? "Saving…" : "Reject"}</button>
                <button type="button" className="flagged-approve-button" disabled={pendingId !== null || !isOpen} onClick={() => void resolve(selected, "approve")}>{pendingId === selected.id ? "Saving…" : "Approve"}</button>
              </>
              : <>
                <button type="button" className="flagged-dismiss-button" disabled={pendingId !== null || !isOpen} onClick={() => void resolve(selected, "dismiss")}>{pendingId === selected.id ? "Saving…" : "Dismiss"}</button>
                <button type="button" className="flagged-delete-button" disabled={pendingId !== null || !isOpen} onClick={() => void resolve(selected, "delete")}>{pendingId === selected.id ? "Saving…" : "Delete"}</button>
              </>}
        </footer>
      </section>
    </div>}
  </>;
}
