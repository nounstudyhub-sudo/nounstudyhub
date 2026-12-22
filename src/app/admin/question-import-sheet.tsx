"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  FileText,
  HelpCircle,
  LoaderCircle,
  Plus,
  Upload,
  X,
} from "lucide-react";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";
import { getImportErrorMessage, QUESTION_CSV_HEADERS, stringifyQuestionCsv } from "@/lib/question-csv";
import { PDF_TO_CSV_PROMPT } from "./question-csv-prompt";

type Course = { id: string; code: string; title: string };
type Bank = { id: string; year: number | null; name?: string; source?: string; questionCount: number };
type QuestionType = "MCQ" | "FBQ" | "TF";
type SingleQuestion = {
  question: string;
  questionType: QuestionType;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string;
};
type Totals = { rows: number; ready: number; needsFixing: number; duplicates: number };
type DryRun = {
  totals: Totals;
  problems: { row: number; message: string }[];
  preview: {
    question: string;
    questionType: QuestionType;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    correctAnswer: string;
    explanation: string;
  }[];
  problemRows: string[][];
  header: string[];
};

const EMPTY_QUESTION: SingleQuestion = {
  question: "",
  questionType: "MCQ",
  optionA: "",
  optionB: "",
  optionC: "",
  optionD: "",
  correctAnswer: "A",
  explanation: "",
};

const EMPTY_DRY_RUN: DryRun = {
  totals: { rows: 0, ready: 0, needsFixing: 0, duplicates: 0 },
  problems: [],
  preview: [],
  problemRows: [],
  header: [...QUESTION_CSV_HEADERS],
};

async function adminRequest(url: string, options?: RequestInit) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) },
  });
  redirectOnAdminUnauthorized(response);
  const data = await response.json();
  if (!response.ok) throw new Error(getImportErrorMessage(data, "The request could not be completed."));
  return data;
}

function downloadCsv(filename: string, rows: readonly (readonly unknown[])[]) {
  const file = new Blob([stringifyQuestionCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function useDialogFocus(dialogRef: React.RefObject<HTMLDivElement | null>, close: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const dialog = dialogRef.current;
    const first = dialog?.querySelector<HTMLElement>("[data-dialog-initial-focus]");
    first?.focus();
  }, [active, dialogRef]);
  useEffect(() => {
    if (!active) return;
    const dialog = dialogRef.current;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.offsetParent !== null);
      if (!items.length) return;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, close, dialogRef]);
}

export default function QuestionImportSheet({
  course,
  banks,
  initialYear,
  onClose,
  onImported,
  onViewBank,
}: {
  course: Course;
  banks: Bank[];
  initialYear?: number;
  onClose: () => void;
  onImported: (message: string) => Promise<void>;
  onViewBank: (bank: Bank) => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const discardDialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const discardTriggerRef = useRef<HTMLElement | null>(null);
  const [mode, setMode] = useState<"single" | "bulk">("bulk");
  const [step, setStep] = useState<"edit" | "review" | "success">("edit");
  const [year, setYear] = useState(String(initialYear ?? new Date().getFullYear()));
  const [single, setSingle] = useState<SingleQuestion>(EMPTY_QUESTION);
  const [csv, setCsv] = useState("");
  const [checked, setChecked] = useState<DryRun>(EMPTY_DRY_RUN);
  const [showAllProblems, setShowAllProblems] = useState(false);
  const [skipInvalid, setSkipInvalid] = useState(true);
  const [helperOpen, setHelperOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [convertingPdf, setConvertingPdf] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [retryAction, setRetryAction] = useState<"check" | "import" | "single" | null>(null);
  const [success, setSuccess] = useState<{ imported: number; invalid: number; duplicates: number }>({
    imported: 0,
    invalid: 0,
    duplicates: 0,
  });

  useEffect(() => {
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => previouslyFocusedRef.current?.focus();
  }, []);

  const dismissDiscardConfirm = useCallback(() => {
    setDiscardConfirmOpen(false);
    window.requestAnimationFrame(() => discardTriggerRef.current?.focus());
  }, []);

  const close = useCallback(() => {
    if (discardConfirmOpen) {
      dismissDiscardConfirm();
      return;
    }
    const singleQuestionIsDirty = single.question.trim().length > 0
      || single.explanation.trim().length > 0
      || single.questionType !== "MCQ"
      || single.optionA.trim().length > 0
      || single.optionB.trim().length > 0
      || single.optionC.trim().length > 0
      || single.optionD.trim().length > 0
      || single.correctAnswer !== "A";
    const dirty = step !== "success" && (csv.trim().length > 0 || singleQuestionIsDirty);
    if (dirty) {
      discardTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setDiscardConfirmOpen(true);
      return;
    }
    onClose();
  }, [csv, dismissDiscardConfirm, discardConfirmOpen, onClose, single, step]);
  useDialogFocus(dialogRef, close, !discardConfirmOpen);
  useDialogFocus(discardDialogRef, dismissDiscardConfirm, discardConfirmOpen);

  function discardAndClose() {
    setDiscardConfirmOpen(false);
    setMode("bulk");
    setStep("edit");
    setYear(String(initialYear ?? new Date().getFullYear()));
    setSingle(EMPTY_QUESTION);
    setCsv("");
    setChecked(EMPTY_DRY_RUN);
    setShowAllProblems(false);
    setSkipInvalid(true);
    setError("");
    setRetryAction(null);
    setHelperOpen(false);
    setPromptOpen(false);
    setSuccess({ imported: 0, invalid: 0, duplicates: 0 });
    onClose();
  }

  const yearBanks = useMemo(
    () => banks.filter((bank) => Number.isInteger(bank.year)).sort((first, second) => Number(second.year) - Number(first.year)),
    [banks],
  );
  const displayedProblems = showAllProblems ? checked.problems : checked.problems.slice(0, 5);
  const activeBank = banks.find((bank) => bank.year === Number(year));

  async function convertPdf(file: File | undefined) {
    if (!file || convertingPdf) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("PDF files must be 5 MB or smaller.");
      return;
    }
    setError("");
    setConvertingPdf(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/admin/convert-pdf", { method: "POST", body: formData });
      redirectOnAdminUnauthorized(response);
      const data = await response.json() as { csv?: string; error?: string; chunks?: number };
      if (!response.ok) throw new Error(data.error || "PDF conversion failed.");
      if (typeof data.csv !== "string" || !data.csv.trim()) throw new Error("The PDF did not contain any complete questions to convert.");
      setCsv(data.csv);
      setStep("edit");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "PDF conversion failed.");
    } finally {
      setConvertingPdf(false);
    }
  }

  async function checkCsv() {
    if (!csv.trim()) {
      setError("Choose or paste a CSV file first.");
      return;
    }
    setError("");
    setRetryAction(null);
    setBusy(true);
    try {
      const result = await adminRequest("/api/admin/import", {
        method: "POST",
        body: JSON.stringify({ courseId: course.id, year, csv, dryRun: true }),
      }) as DryRun;
      setChecked(result);
      setShowAllProblems(false);
      setSkipInvalid(true);
      setStep("review");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not check the CSV.");
      setRetryAction("check");
    } finally {
      setBusy(false);
    }
  }

  async function importCsv() {
    if (!skipInvalid && checked.totals.needsFixing > 0) return;
    setBusy(true);
    setError("");
    setRetryAction(null);
    try {
      const data = await adminRequest("/api/admin/import", {
        method: "POST",
        body: JSON.stringify({ courseId: course.id, year, csv, skipInvalid }),
      }) as { imported: number; invalid: number; duplicates: number; bankId: string };
      setSuccess({
        imported: data.imported,
        invalid: data.invalid,
        duplicates: data.duplicates,
      });
      await onImported(
        `${data.imported} questions imported${data.invalid ? `; ${data.invalid} invalid rows skipped` : ""}${data.duplicates ? `; ${data.duplicates} duplicate rows skipped` : ""}.`,
      );
      setStep("success");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Question import failed.");
      setRetryAction("import");
    } finally {
      setBusy(false);
    }
  }

  async function submitSingle() {
    setError("");
    setRetryAction(null);
    setBusy(true);
    try {
      const data = await adminRequest("/api/admin/import", {
        method: "POST",
        body: JSON.stringify({ courseId: course.id, year, singleQuestion: single }),
      }) as { imported: number };
      setSuccess({ imported: data.imported, invalid: 0, duplicates: 0 });
      await onImported(`${data.imported} question imported.`);
      setStep("success");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Question could not be saved.");
      setRetryAction("single");
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "bulk") {
      if (step === "edit") void checkCsv();
      else if (step === "review") void importCsv();
    } else {
      void submitSingle();
    }
  }

  function resetForMore() {
    setStep("edit");
    setSingle(EMPTY_QUESTION);
    setCsv("");
    setChecked(EMPTY_DRY_RUN);
    setError("");
    setRetryAction(null);
    setMode("single");
  }

  function saveFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("CSV files must be 5 MB or smaller.");
      return;
    }
    setError("");
    void file.text().then(setCsv).catch(() => setError("Could not read the selected CSV file."));
  }

  function updateQuestionType(questionType: QuestionType) {
    setSingle((current) => ({
      ...current,
      questionType,
      optionA: questionType === "TF" ? "True" : questionType === "MCQ" ? current.optionA : "",
      optionB: questionType === "TF" ? "False" : questionType === "MCQ" ? current.optionB : "",
      optionC: questionType === "MCQ" ? current.optionC : "",
      optionD: questionType === "MCQ" ? current.optionD : "",
      correctAnswer: questionType === "FBQ" ? "" : ["A", "B", "C", "D"].includes(current.correctAnswer) ? current.correctAnswer : "A",
    }));
  }

  function viewBank() {
    if (!activeBank) return;
    onViewBank(activeBank);
    onClose();
  }

  return <div
    className="admin-question-sheet-backdrop"
    onMouseDown={(event) => {
      if (event.target === event.currentTarget) close();
    }}
  >
    <section
      ref={dialogRef}
      className="admin-question-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-question-sheet-title"
    >
      <header className="admin-question-sheet-header">
        <div className="admin-question-sheet-heading">
          <span className="admin-question-sheet-eyebrow">{course.code} · QUESTION BANK</span>
          <h2 id="admin-question-sheet-title">{step === "success" ? "Import complete" : "Add questions"}</h2>
        </div>
        <button type="button" className="admin-question-sheet-close" onClick={close} aria-label="Close question import" data-dialog-initial-focus><X size={20} /></button>
      </header>
      <div className="admin-question-sheet-content">
        {step === "success" ? <div className="admin-question-import-success" role="status">
          <span className="admin-question-success-icon"><Check size={25} /></span>
          <h3>{success.imported} {success.imported === 1 ? "question" : "questions"} added</h3>
          <p>Saved to the {year} question bank for {course.code}.</p>
          {(success.invalid > 0 || success.duplicates > 0) && <p className="admin-question-success-detail">
            {success.invalid > 0 && `${success.invalid} invalid ${success.invalid === 1 ? "row" : "rows"} skipped`}
            {success.invalid > 0 && success.duplicates > 0 ? " · " : ""}
            {success.duplicates > 0 && `${success.duplicates} duplicate ${success.duplicates === 1 ? "row" : "rows"} skipped`}
          </p>}
          <div className="admin-question-sheet-actions">
            <button type="button" className="admin-question-sheet-secondary" onClick={resetForMore}><Plus size={16} /> Add more</button>
            <button type="button" className="admin-question-sheet-primary" onClick={viewBank} disabled={!activeBank}>View bank <ChevronRight size={16} /></button>
          </div>
        </div> : <form onSubmit={handleSubmit}>
          <div className="admin-question-step-indicator" aria-label="Question import steps">
            <span className={step === "edit" ? "current" : "done"}><i>1</i> Add questions</span><b aria-hidden="true">—</b>
            <span className={step === "review" ? "current" : ""}><i>2</i> Check &amp; import</span>
          </div>

          <section className="admin-question-form-section" aria-labelledby="question-year-title">
            <div className="admin-question-section-heading">
              <span className="admin-question-step-number">1</span>
              <div><h3 id="question-year-title">Choose the question-bank year</h3><p>Save questions in a new or existing year bank.</p></div>
            </div>
            <div className="admin-question-year-chips">
              {yearBanks.slice(0, 3).map((bank) => <button
                type="button"
                key={bank.id}
                className={year === String(bank.year) ? "active" : ""}
                onClick={() => setYear(String(bank.year))}
              >{bank.year} <small>{bank.questionCount} {bank.questionCount === 1 ? "question" : "questions"}</small></button>)}
              <label className="admin-question-year-other"><span>Other year</span><input aria-label="Other question-bank year" type="number" min="1900" max="2200" value={year} onChange={(event) => setYear(event.target.value)} /></label>
            </div>
            {activeBank && <p className="admin-question-bank-hint">Questions will be added to the existing {year} bank ({activeBank.questionCount} {activeBank.questionCount === 1 ? "question" : "questions"}).</p>}
            {!activeBank && <p className="admin-question-bank-hint">A {year} question bank will be created when you import.</p>}
          </section>

          <section className="admin-question-form-section" aria-labelledby="question-entry-title">
            <div className="admin-question-section-heading">
              <span className="admin-question-step-number">2</span>
              <div><h3 id="question-entry-title">Add questions</h3><p>Enter one question or import a CSV question bank.</p></div>
            </div>
            <div className="admin-question-entry-tabs" role="tablist" aria-label="Question entry type">
              <button type="button" role="tab" aria-selected={mode === "single"} className={mode === "single" ? "active" : ""} onClick={() => { setMode("single"); setStep("edit"); setError(""); }}>One question</button>
              <button type="button" role="tab" aria-selected={mode === "bulk"} className={mode === "bulk" ? "active" : ""} onClick={() => { setMode("bulk"); setStep("edit"); setError(""); }}>Bulk CSV</button>
            </div>

            {mode === "single" ? <div className="admin-question-single-form">
              <div className="admin-question-type-tabs" role="group" aria-label="Question type">
                <button type="button" aria-pressed={single.questionType === "MCQ"} onClick={() => updateQuestionType("MCQ")}>Multiple choice</button>
                <button type="button" aria-pressed={single.questionType === "TF"} onClick={() => updateQuestionType("TF")}>True / False</button>
                <button type="button" aria-pressed={single.questionType === "FBQ"} onClick={() => updateQuestionType("FBQ")}>Fill in blank</button>
              </div>
              <label className="admin-question-full-field">Question<textarea required rows={2} value={single.question} onChange={(event) => setSingle({ ...single, question: event.target.value })} placeholder="Enter the question" /></label>
              {single.questionType === "MCQ" ? <>
                <div className="admin-question-options-heading"><strong>Answer options</strong><small>Select the correct answer</small></div>
                <div className="admin-question-options-grid">{(["A", "B", "C", "D"] as const).map((letter) => <label className="admin-question-option-field" key={letter}>
                  <input type="radio" name="correctAnswer" aria-label={`Mark option ${letter} correct`} checked={single.correctAnswer === letter} onChange={() => setSingle({ ...single, correctAnswer: letter })} />
                  <span>{letter}</span><input required aria-label={`Option ${letter}`} value={single[`option${letter}`]} onChange={(event) => setSingle({ ...single, [`option${letter}`]: event.target.value })} placeholder={`Option ${letter}`} />
                </label>)}</div>
              </> : single.questionType === "TF" ? <label className="admin-question-full-field">Correct answer<select value={single.correctAnswer} onChange={(event) => setSingle({ ...single, correctAnswer: event.target.value })}><option value="A">True</option><option value="B">False</option></select></label>
                : <label className="admin-question-full-field">Correct answer<input required value={single.correctAnswer} onChange={(event) => setSingle({ ...single, correctAnswer: event.target.value })} placeholder="Exact missing word or phrase" /></label>}
              <label className="admin-question-full-field">Explanation <span className="admin-question-optional">Optional</span><textarea rows={2} value={single.explanation} onChange={(event) => setSingle({ ...single, explanation: event.target.value })} placeholder="Add an explanation (optional)" /></label>
            </div> : <div className="admin-question-bulk-form">
              <div className="admin-question-file-row">
                <label className="admin-question-file-tile"><input type="file" accept=".csv,text/csv" onChange={(event) => saveFile(event.target.files?.[0])} /><span><Upload size={19} /><strong>Choose CSV file</strong><small>5 MB max · .csv</small></span></label>
                <button type="button" className="admin-question-pdf-tile" disabled={convertingPdf} onClick={() => document.getElementById("admin-question-pdf-input")?.click()}>
                  {convertingPdf ? <LoaderCircle size={20} className="admin-question-spin" /> : <FileText size={20} />}
                  <strong>{convertingPdf ? "Converting…" : "Convert PDF"}</strong><small>Text-based PDFs · 5 MB max</small>
                  <input id="admin-question-pdf-input" type="file" accept=".pdf,application/pdf" onChange={(event) => { void convertPdf(event.target.files?.[0]); event.currentTarget.value = ""; }} />
                </button>
              </div>
              <label className="admin-question-full-field">Paste or edit CSV<textarea readOnly={step === "review"} rows={5} value={csv} onChange={(event) => setCsv(event.target.value)} placeholder={QUESTION_CSV_HEADERS.join(",")} /></label>
              <div className="admin-question-template-actions">
                <button type="button" onClick={() => downloadCsv("question-bank-template.csv", [
                  QUESTION_CSV_HEADERS,
                  ["What is the capital of Nigeria?", "MCQ", "Lagos", "Abuja", "Kano", "Ibadan", "B", "Abuja is Nigeria's capital."],
                  ["The Earth orbits the Sun.", "TF", "True", "False", "", "", "A", "Earth completes one orbit around the Sun each year."],
                ])}><ArrowDownToLine size={15} /> Download CSV template</button>
              </div>

              <div className="admin-question-prompt-helper">
                <button type="button" aria-expanded={helperOpen} onClick={() => setHelperOpen((value) => !value)}><HelpCircle size={16} /> PDF-to-CSV prompt helper {helperOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
                {helperOpen && <div>
                  <p>Copy this prompt into your AI tool together with the PDF text. Always review the generated CSV before importing.</p>
                  <div className="admin-question-prompt-actions">
                    <button type="button" onClick={() => void navigator.clipboard.writeText(PDF_TO_CSV_PROMPT).then(() => setError("Prompt copied to clipboard.")).catch(() => setError("Could not copy the prompt."))}><Clipboard size={15} /> Copy prompt</button>
                    <button type="button" onClick={() => setPromptOpen(true)}>Show full prompt</button>
                  </div>
                </div>}
              </div>
            </div>}
          </section>

          {step === "review" && mode === "bulk" && <section className="admin-question-review" aria-labelledby="question-review-title">
            <div className="admin-question-section-heading">
              <span className="admin-question-step-number">3</span>
              <div><h3 id="question-review-title">Check results</h3><p>Review validation and duplicate checks before importing.</p></div>
            </div>
            <div className="admin-question-review-totals" aria-live="polite">
              <div className="ready"><strong>{checked.totals.ready}</strong><span>Ready to import</span></div>
              <div className="fixing"><strong>{checked.totals.needsFixing}</strong><span>Needs fixing</span></div>
              <div className="duplicate"><strong>{checked.totals.duplicates}</strong><span>Duplicates</span></div>
            </div>
            <p className="admin-question-review-summary">{checked.totals.rows} rows checked for {course.code} · {year}</p>
            {checked.preview.length > 0 && <div className="admin-question-preview-list">
              <h4>Ready question preview</h4>
              {checked.preview.map((question, index) => <article key={`${index}-${question.question}`}>
                <span>{question.questionType}</span><strong>{question.question}</strong>
                <small>Correct answer: {question.questionType === "FBQ" ? question.correctAnswer : `${question.correctAnswer}. ${question[`option${question.correctAnswer}` as "optionA" | "optionB" | "optionC" | "optionD"]}`}</small>
              </article>)}
            </div>}
            {checked.problems.length > 0 && <div className="admin-question-problem-list">
              <h4><AlertCircle size={16} /> Rows that need attention</h4>
              {displayedProblems.map((problem, index) => <p key={`${problem.row}-${index}`}><strong>{problem.row ? `Row ${problem.row}` : "CSV"}:</strong> {problem.message}</p>)}
              {checked.problems.length > 5 && <button type="button" onClick={() => setShowAllProblems((value) => !value)}>{showAllProblems ? "Show fewer" : `Show all ${checked.problems.length} issues`}</button>}
              {checked.problemRows.length > 0 && <button type="button" onClick={() => downloadCsv("question-bank-rows-to-fix.csv", [checked.header, ...checked.problemRows])}><ArrowDownToLine size={15} /> Download rows to fix</button>}
            </div>}
            {checked.totals.needsFixing > 0 && <label className="admin-question-skip-toggle">
              <input type="checkbox" checked={skipInvalid} onChange={(event) => setSkipInvalid(event.target.checked)} />
              <span><strong>Skip rows that need fixing</strong><small>Only ready, non-duplicate questions will be imported.</small></span>
            </label>}
          </section>}

          {error && <div className={`admin-question-sheet-alert${error.includes("copied") ? " success" : ""}`} role={error.includes("copied") ? "status" : "alert"}><AlertCircle size={16} /><span>{error}</span>{retryAction && <button type="button" onClick={() => {
            if (retryAction === "check") void checkCsv();
            else if (retryAction === "import") void importCsv();
            else void submitSingle();
          }}>Retry</button>}</div>}
          <footer className="admin-question-sheet-actions">
            {step === "edit" ? <button type="submit" className="admin-question-sheet-primary" disabled={busy || convertingPdf || !year.trim()}>
              {busy ? <><LoaderCircle size={16} className="admin-question-spin" /> Checking…</> : mode === "bulk" ? <><Check size={16} /> Check file</> : <><Plus size={16} /> Add question</>}
            </button> : <button type="button" className="admin-question-sheet-secondary" onClick={() => setStep("edit")}><ChevronLeft size={16} /> Back to edit</button>}
            {step === "review" && <button type="button" className="admin-question-sheet-primary" onClick={() => void importCsv()} disabled={busy || checked.totals.ready === 0 || (!skipInvalid && checked.totals.needsFixing > 0)}>
              {busy ? <><LoaderCircle size={16} className="admin-question-spin" /> Importing…</> : <><Check size={16} /> Import {checked.totals.ready} {checked.totals.ready === 1 ? "question" : "questions"}</>}
            </button>}
            {step === "review" && checked.totals.ready === 0 && <p className="admin-question-no-ready">No new valid questions are ready to import.</p>}
          </footer>
        </form>}
      </div>
      {promptOpen && <div className="admin-question-prompt-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPromptOpen(false); }}>
        <section className="admin-question-prompt-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-question-prompt-title">
          <header><h3 id="admin-question-prompt-title">PDF-to-CSV prompt</h3><button type="button" onClick={() => setPromptOpen(false)} aria-label="Close prompt"><X size={18} /></button></header>
          <pre>{PDF_TO_CSV_PROMPT}</pre>
          <button type="button" className="admin-question-sheet-primary" onClick={() => void navigator.clipboard.writeText(PDF_TO_CSV_PROMPT).then(() => setPromptOpen(false)).catch(() => setError("Could not copy the prompt."))}><Clipboard size={15} /> Copy prompt</button>
        </section>
      </div>}
    </section>
    {discardConfirmOpen && <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => { if (event.target === event.currentTarget) dismissDiscardConfirm(); }}
    >
      <div ref={discardDialogRef} className="w-full max-w-[380px] rounded-[18px] border border-[#dfe9e2] bg-white p-5 shadow-xl" role="alertdialog" aria-modal="true" aria-labelledby="admin-question-discard-title" aria-describedby="admin-question-discard-description">
        <h2 id="admin-question-discard-title" className="m-0 font-serif text-[20px] font-bold text-[#132019]">Discard this form?</h2>
        <p id="admin-question-discard-description" className="mt-2 text-[14px] leading-relaxed text-[#5b6b62]">Your unsaved question entry will be lost if you close this form.</p>
        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button type="button" data-dialog-initial-focus onClick={dismissDiscardConfirm} className="h-10 rounded-[12px] border border-[#dfe9e2] bg-white px-4 text-[14px] font-semibold text-[#132019] hover:bg-[#f8faf9]">Keep editing</button>
          <button type="button" onClick={discardAndClose} className="h-10 rounded-[12px] bg-[#b3363a] px-4 text-[14px] font-semibold text-white hover:bg-[#962c30]">Discard</button>
        </div>
      </div>
    </div>}
  </div>;
}
