"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import Link from "next/link";
import { AlertCircle, ChevronDown, ChevronRight, Search, Sparkles, X } from "lucide-react";
import "./study-materials.css";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";

type MaterialType = "material" | "summary";
type Course = {
  id: string;
  code: string;
  title: string;
  materialPdfUrl?: string;
  summaryPdfUrl?: string;
  extractionFailed?: boolean;
};
type ExtractionJob = {
  kind: MaterialType;
  sourceUrl: string;
  status: "pending" | "processing" | "queued" | "complete" | "failed" | "no_text";
  attempts: number;
  pageCount: number;
  pagesProcessed?: number;
  pagesTotal?: number;
  wordCount?: number;
  extractedChars: number;
  chunkCount: number;
  error?: string | null;
  extractionStatus?: "not_started" | "queued" | "processing" | "done" | "failed";
  extractionStage?: "downloading" | "reading" | "cleaning" | "indexing";
  errorCode?: string | null;
  errorMessage?: string | null;
  errorDetail?: string | null;
};
type AiSummaryJob = {
  status: "pending" | "processing" | "complete" | "failed" | "no_source";
  generatedCount: number;
  aiProvider?: "groq" | "openrouter" | "gemini" | null;
  aiPriority?: number | null;
  error?: string | null;
};
type ProviderHealth = {
  provider: "groq" | "openrouter" | "gemini";
  configured: boolean;
  ok: boolean;
  model?: string;
  latencyMs?: number;
  error?: string;
};

async function readResponse(response: Response) {
  redirectOnAdminUnauthorized(response);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new Error(response.status === 401 ? "Admin access required." : "The server returned an unexpected response.");
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

type StudyMaterialsFilter = "all" | "needs-material" | "needs-summary" | "complete" | "needs-attention";

export default function StudyMaterialsOverview({
  courses,
  loading,
  error,
  onRetry,
}: {
  courses: Course[];
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StudyMaterialsFilter>("all");
  const [visibleCount, setVisibleCount] = useState(30);
  const [providerHealth, setProviderHealth] = useState<ProviderHealth[] | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState("");
  const [backfillRunning, setBackfillRunning] = useState(false);
  const [backfillStatus, setBackfillStatus] = useState("");
  const [toolsOpen, setToolsOpen] = useState(() => typeof window !== "undefined" && sessionStorage.getItem("admin-study-materials-ai-tools") === "open");
  const [backfillConfirmOpen, setBackfillConfirmOpen] = useState(false);
  const courseCounts = useMemo(() => ({
    all: courses.length,
    needsMaterial: courses.filter((course) => !course.materialPdfUrl?.trim()).length,
    needsSummary: courses.filter((course) => !course.summaryPdfUrl?.trim()).length,
    complete: courses.filter((course) => Boolean(course.materialPdfUrl?.trim() && course.summaryPdfUrl?.trim())).length,
    needsAttention: courses.filter((course) => course.extractionFailed).length,
    material: courses.filter((course) => Boolean(course.materialPdfUrl?.trim())).length,
    summaries: courses.filter((course) => Boolean(course.summaryPdfUrl?.trim())).length,
  }), [courses]);
  const filteredCourses = useMemo(() => {
    const query = search.trim().toLowerCase();
    return courses
      .filter((course) => `${course.code} ${course.title}`.toLowerCase().includes(query))
      .filter((course) => {
        const hasMaterial = Boolean(course.materialPdfUrl?.trim());
        const hasSummary = Boolean(course.summaryPdfUrl?.trim());
        return filter === "all"
          || (filter === "needs-material" && !hasMaterial)
          || (filter === "needs-summary" && !hasSummary)
          || (filter === "complete" && hasMaterial && hasSummary)
          || (filter === "needs-attention" && Boolean(course.extractionFailed));
      })
      .sort((first, second) => first.code.localeCompare(second.code, undefined, { sensitivity: "base" }) || first.title.localeCompare(second.title));
  }, [courses, filter, search]);

  async function checkProviderHealth() {
    setHealthLoading(true);
    setHealthError("");
    try {
      const data = await readResponse(await fetch("/api/admin/ai-health", { cache: "no-store" }));
      setProviderHealth(data.providers);
    } catch (cause) {
      setHealthError(cause instanceof Error ? cause.message : "Could not check AI provider health.");
    } finally {
      setHealthLoading(false);
    }
  }

  async function backfillPdfText() {
    setBackfillConfirmOpen(false);
    setBackfillRunning(true);
    setBackfillStatus("Starting PDF backfill…");
    try {
      const data = await readResponse(await fetch("/api/admin/courses/backfill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }));
      const targets = data.targets as { courseId: string; code: string; type: MaterialType }[];
      if (!targets.length) {
        setBackfillStatus("No uploaded course PDFs need indexing.");
        return;
      }
      setBackfillStatus(`Indexing 0 of ${targets.length} PDFs`);
      let completed = 0;
      let failed = 0;
      for (const [index, target] of targets.entries()) {
        setBackfillStatus(`Indexing ${index + 1} of ${targets.length} PDFs`);
        try {
          const jobData = await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(target.courseId)}/materials/retry`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: target.type }),
          }));
          if (jobData.job?.extractionStatus === "failed" || jobData.job?.status === "failed") failed += 1;
          else completed += 1;
        } catch {
          failed += 1;
        }
      }
      setBackfillStatus(`Backfill finished: ${completed} done, ${failed} failed, ${targets.length - completed - failed} skipped.`);
    } catch (cause) {
      setBackfillStatus(cause instanceof Error ? cause.message : "Could not start PDF backfill.");
    } finally {
      setBackfillRunning(false);
    }
  }

  const changeSearch = (value: string) => {
    setSearch(value);
    setVisibleCount(30);
  };
  const changeFilter = (value: StudyMaterialsFilter) => {
    setFilter(value);
    setVisibleCount(30);
  };
  const filterOptions: { key: StudyMaterialsFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: courseCounts.all },
    { key: "needs-material", label: "Needs material", count: courseCounts.needsMaterial },
    { key: "needs-summary", label: "Needs summary", count: courseCounts.needsSummary },
    { key: "complete", label: "Complete", count: courseCounts.complete },
    { key: "needs-attention", label: "Needs attention", count: courseCounts.needsAttention },
  ];

  return <section className="study-materials-page study-materials-overview">
    <header className="study-materials-overview-heading">
      <h2>Study materials</h2>
      <p>Upload or replace course PDFs and student summaries.</p>
    </header>
    <div className="study-materials-overview-stats" aria-label="Study materials statistics">
      <article><span>Courses</span><strong>{courseCounts.all}</strong></article>
      <article><span>With course material</span><strong>{courseCounts.material}</strong></article>
      <article><span>With summary</span><strong>{courseCounts.summaries}</strong></article>
      <article className={courseCounts.needsAttention ? "attention" : ""}><span>Need attention</span><strong>{courseCounts.needsAttention}</strong></article>
    </div>
    <section className="study-materials-ai-tools">
      <button type="button" className="study-materials-ai-tools-toggle" aria-expanded={toolsOpen} onClick={() => {
        const next = !toolsOpen;
        setToolsOpen(next);
        sessionStorage.setItem("admin-study-materials-ai-tools", next ? "open" : "closed");
      }}>
        <span className="study-materials-ai-icon"><Sparkles size={18} aria-hidden="true" /></span>
        <strong>AI tools</strong>
        <ChevronDown size={18} className={toolsOpen ? "open" : ""} aria-hidden="true" />
      </button>
      {toolsOpen && <div className="study-materials-ai-tools-body">
        <div className="study-materials-health">
          <div><strong>AI provider health</strong><small>Checks provider credentials and response access.</small></div>
          <div className="study-materials-health-actions">
            <button type="button" className="study-materials-job-button" disabled={healthLoading} onClick={() => void checkProviderHealth()}>{healthLoading ? "Checking…" : "Check providers"}</button>
            <button type="button" className="study-materials-job-button" disabled={backfillRunning} onClick={() => setBackfillConfirmOpen(true)}>{backfillRunning ? "Backfill running…" : "Backfill PDF indexes"}</button>
          </div>
          {healthError && <p className="study-materials-error" role="alert">{healthError}</p>}
          {backfillStatus && <p className="study-materials-backfill-status" role="status">{backfillStatus}</p>}
          {providerHealth && <ul aria-live="polite">{["groq", "openrouter", "gemini"].map((name) => {
            const provider = providerHealth.find((item) => item.provider === name);
            if (!provider) return null;
            return <li key={provider.provider}>
              <span className={`study-materials-health-dot ${provider.ok ? "ok" : "bad"}`} />
              <strong>{provider.provider}</strong>
              <span>{provider.ok ? "OK" : "Failed"}{provider.ok && provider.latencyMs != null ? ` · ${provider.latencyMs} ms` : provider.error ? ` · ${provider.error}` : ""}</span>
              <small>Checked just now</small>
            </li>;
          })}</ul>}
        </div>
      </div>}
    </section>
    <label className="study-materials-search study-materials-overview-search">
      <Search size={18} aria-hidden="true" />
      <input id="study-materials-search" type="search" value={search} onChange={(event) => changeSearch(event.target.value)} placeholder="Search by course code or title" />
      {search && <button type="button" className="study-materials-clear-search" aria-label="Clear search" onClick={() => changeSearch("")}><X size={16} /></button>}
    </label>
    <div className="study-materials-filter-row" role="group" aria-label="Filter courses by PDF status">
      {filterOptions.map((option) => <button type="button" key={option.key} aria-pressed={filter === option.key} className={filter === option.key ? "active" : ""} onClick={() => changeFilter(option.key)}>
        {option.label} {option.count}
      </button>)}
    </div>
    <div className="study-materials-overview-list" aria-busy={loading}>
      {loading ? <div className="study-materials-overview-skeletons" role="status" aria-label="Loading courses">{[0, 1, 2].map((item) => <span key={item}/>)}</div>
        : error ? <div className="study-materials-overview-error" role="alert"><span>{error}</span><button type="button" onClick={onRetry}>Retry</button></div>
          : filteredCourses.slice(0, visibleCount).map((course) => {
            const hasMaterial = Boolean(course.materialPdfUrl?.trim());
            const hasSummary = Boolean(course.summaryPdfUrl?.trim());
            return <Link href={`/admin/study-materials/${course.id}`} className="study-materials-course" key={course.id}>
              <span className="study-materials-course-left">
                <span className="study-materials-course-mark" aria-hidden="true">{course.code.slice(0, 1)}</span>
                <span className="study-materials-course-info">
                  <strong>{course.code}</strong>
                  <b>{course.title}</b>
                  <span className="study-materials-overview-statuses">
                    <span className={`study-materials-badge ${hasMaterial ? "has-file" : "no-file"}`}>Material: {hasMaterial ? "Available" : "Missing"}</span>
                    <span className={`study-materials-badge ${hasSummary ? "has-file" : "no-file"}`}>Summary: {hasSummary ? "Available" : "Missing"}</span>
                  </span>
                </span>
              </span>
              <ChevronRight className="study-materials-open" size={20} aria-hidden="true" />
            </Link>;
          })}
      {!loading && !error && !filteredCourses.length && <p className="study-materials-empty">{courses.length ? "No courses match your search." : "No study materials yet"}{courses.length > 0 && <button type="button" onClick={() => { setSearch(""); setFilter("all"); }}>Clear search</button>}</p>}
    </div>
    {!loading && !error && <footer className="study-materials-overview-footer">
      <span>Showing {Math.min(visibleCount, filteredCourses.length)} of {filteredCourses.length} courses</span>
      {visibleCount < filteredCourses.length && <button type="button" onClick={() => setVisibleCount((count) => count + 30)}>Load more</button>}
    </footer>}
    {backfillConfirmOpen && <div className="study-materials-confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setBackfillConfirmOpen(false); }} role="presentation">
      <section className="study-materials-confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="backfill-confirm-title">
        <h2 id="backfill-confirm-title">Backfill PDF indexes?</h2>
        <p>This reads every uploaded PDF that has not been indexed. It may take a few minutes.</p>
        <div className="study-materials-confirm-actions">
          <button type="button" className="secondary" onClick={() => setBackfillConfirmOpen(false)}>Cancel</button>
          <button type="button" className="primary" onClick={() => void backfillPdfText()}>Start backfill</button>
        </div>
      </section>
    </div>}
  </section>;
}

export function StudyMaterialsManager({ courseId, onBack }: { courseId: string; onBack: () => void }) {
  const [course, setCourse] = useState<Course | null>(null);
  const [extractionJobs, setExtractionJobs] = useState<ExtractionJob[]>([]);
  const [aiSummaryJob, setAiSummaryJob] = useState<AiSummaryJob | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState<Record<MaterialType, boolean>>({ material: false, summary: false });
  const [deleting, setDeleting] = useState<Record<MaterialType, boolean>>({ material: false, summary: false });
  const [retrying, setRetrying] = useState<Record<MaterialType, boolean>>({ material: false, summary: false });
  const [summaryGenerating, setSummaryGenerating] = useState(false);
  const [success, setSuccess] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<MaterialType | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`, {
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
    })
      .then(readResponse)
      .then((data) => {
        if (!active) return;
        setCourse(data.course);
        setExtractionJobs(data.extractionJobs ?? []);
        setAiSummaryJob(data.aiSummaryJob ?? null);
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load course materials."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [courseId]);

  useEffect(() => {
    let active = true;
    const hasRunningJob = extractionJobs.some((job) => job.status === "pending" || job.status === "processing" || job.status === "queued" || job.extractionStatus === "queued" || job.extractionStatus === "processing");
    if (!hasRunningJob) return;
    const timer = window.setInterval(() => {
      fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`, { credentials: "include", cache: "no-store" })
        .then(readResponse)
        .then((data) => {
          if (!active) return;
          setCourse(data.course);
          setExtractionJobs(data.extractionJobs ?? []);
          setAiSummaryJob(data.aiSummaryJob ?? null);
        })
        .catch(() => undefined);
    }, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [courseId, extractionJobs]);

  async function uploadPdf(type: MaterialType, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf") || (file.type && file.type !== "application/pdf")) {
      setError("Select a PDF file to upload.");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError("PDF must be 50 MB or smaller.");
      return;
    }
    const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    if (new TextDecoder().decode(header) !== "%PDF-") {
      setError("The selected file is not a valid PDF.");
      return;
    }
    setError("");
    setSuccess("");
    setUploading((current) => ({ ...current, [type]: true }));
    try {
      const signedData = await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, sizeBytes: file.size }),
      }));
      const uploadResponse = await fetch(signedData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/pdf" },
        body: file,
      });
      if (!uploadResponse.ok) throw new Error("Supabase Storage could not save the PDF.");
      const savedData = await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, url: signedData.publicUrl }),
      }));
      setCourse((current) => current ? { ...current, [type === "material" ? "materialPdfUrl" : "summaryPdfUrl"]: signedData.publicUrl } : current);
      setAiSummaryJob((current) => current ? { ...current, status: "pending", error: null } : current);
      if (savedData.extraction) setExtractionJobs((current) => [...current.filter((job) => job.kind !== type), savedData.extraction as ExtractionJob]);
      const status = savedData.extraction?.status;
      setSuccess(status === "complete"
        ? `${type === "material" ? "Course material" : "Summary"} PDF saved and ${savedData.extraction.chunkCount} text chunks were indexed.`
        : status === "no_text"
          ? "PDF saved, but no selectable text was found. Scanned PDFs need OCR."
          : status === "failed"
            ? `PDF saved, but text extraction failed: ${savedData.extraction.error || "Retry extraction."}`
            : `${type === "material" ? "Course material" : "Summary"} PDF saved.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload the PDF.");
    } finally {
      setUploading((current) => ({ ...current, [type]: false }));
    }
  }

  async function deletePdf(type: MaterialType) {
    setError("");
    setSuccess("");
    setDeleting((current) => ({ ...current, [type]: true }));
    try {
      await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      }));
      setCourse((current) => current ? { ...current, [type === "material" ? "materialPdfUrl" : "summaryPdfUrl"]: undefined } : current);
      setExtractionJobs((current) => current.filter((job) => job.kind !== type));
      setSuccess(`${type === "material" ? "Course material" : "Summary"} PDF deleted.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the PDF.");
    } finally {
      setDeleting((current) => ({ ...current, [type]: false }));
    }
  }

  async function retryExtraction(type: MaterialType) {
    setError("");
    setSuccess("");
    setRetrying((current) => ({ ...current, [type]: true }));
    try {
      const data = await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      }));
      setExtractionJobs((current) => [...current.filter((job) => job.kind !== type), data.job as ExtractionJob]);
      setSuccess(data.job.status === "complete"
        ? `PDF text indexed: ${data.job.chunkCount} chunks across ${data.job.pageCount} pages.`
        : data.job.error || `PDF extraction status: ${data.job.status}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not retry PDF extraction.");
    } finally {
      setRetrying((current) => ({ ...current, [type]: false }));
    }
  }

  async function generateSummaryQuestions() {
    setError("");
    setSuccess("");
    setSummaryGenerating(true);
    try {
      const data = await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/summary-questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }));
      setAiSummaryJob(data.job ?? null);
      setSuccess(`${data.generatedCount} unique AI summary questions saved.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate AI summary questions.");
    } finally {
      setSummaryGenerating(false);
    }
  }

  async function previewPdf(type: MaterialType) {
    setError("");
    try {
      const data = await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials?type=${type}`, { cache: "no-store" }));
      if (typeof data.signedUrl !== "string") throw new Error("Could not prepare the PDF preview.");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the PDF.");
    }
  }

  if (loading) return <div className="study-materials-loading" role="status">Loading course materials…</div>;
  if (!course) return <section className="study-materials-page">
    <button className="study-materials-back" type="button" onClick={onBack}>← All study materials</button>
    <p className="study-materials-error" role="alert">{error || "Course not found."}</p>
  </section>;

  const pdfSections: { type: MaterialType; title: string; field: "materialPdfUrl" | "summaryPdfUrl" }[] = [
    { type: "material", title: "Course Material PDF", field: "materialPdfUrl" },
    { type: "summary", title: "Summary PDF", field: "summaryPdfUrl" },
  ];
  const hasIndexedText = extractionJobs.some((job) => job.status === "complete" && job.chunkCount > 0);

  return <section className="study-materials-page">
    <button className="study-materials-back" type="button" onClick={onBack}>← All study materials</button>
    <div className="study-materials-detail-heading"><span className="study-materials-course-mark">{course.code.slice(0, 1)}</span><div><h2>{course.code}</h2><p>{course.title}</p></div></div>
    {error && <p className="study-materials-error" role="alert">{error}</p>}
    {success && <p className="study-materials-success" role="status">{success}</p>}
    <div className="study-materials-upload-grid">
      {pdfSections.map(({ type, title, field }) => {
        const url = course[field];
        const isBusy = uploading[type] || deleting[type];
        const job = extractionJobs.find((item) => item.kind === type && item.sourceUrl === url);
        return <article className="study-materials-upload-card" key={type}>
          <div className="study-materials-upload-title"><span aria-hidden="true">▤</span><div><h3>{title}</h3><p>PDF only · one file per course</p></div></div>
          {url?.trim() ? <div className="study-materials-current-file">
            <span className="study-materials-check" aria-label="PDF uploaded">✓</span>
            <div className="study-materials-file-links"><strong>PDF uploaded</strong><button type="button" className="study-materials-preview-link" onClick={() => void previewPdf(type)}>Preview / Download PDF ↗</button></div>
            <button type="button" className="study-materials-delete" disabled={isBusy} onClick={() => setDeleteConfirm(type)}>{deleting[type] ? "Deleting…" : "Delete"}</button>
          </div> : <p className="study-materials-no-file">No file uploaded yet — Select PDF to upload</p>}
          {url?.trim() && <div className="study-materials-extraction">
            <div>
              <strong>Text extraction: {job?.extractionStatus === "done" || job?.status === "complete" ? "done" : job?.extractionStatus ?? job?.status ?? "not started"}</strong>
              <small>{job?.status === "complete"
                ? `${job.pagesTotal ?? job.pageCount} pages · ${job.wordCount ?? 0} words · Indexed`
                : job?.extractionStatus === "processing"
                  ? `Reading page ${job.pagesProcessed || 0} of ${job.pagesTotal || "?"}`
                  : job?.errorMessage || job?.error || "Build a searchable text index to ground practice questions."}</small>
            </div>
            {job?.status !== "complete" && <button type="button" className="study-materials-job-button" disabled={isBusy || retrying[type] || job?.status === "processing"} onClick={() => void retryExtraction(type)}>{retrying[type] ? "Indexing…" : job?.status === "failed" || job?.status === "no_text" ? "Retry extraction" : "Build text index"}</button>}
          </div>}
          {(job?.status === "failed" || job?.status === "no_text") && <div className="study-materials-failed-panel" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <div>
              <strong>{job.errorMessage || job.error || "The PDF could not be indexed."}</strong>
              <details><summary>Technical details</summary><p>{job.errorDetail || job.error || "No technical details are available."}</p><small>Attempts: {job.attempts}</small></details>
              <div className="study-materials-failed-actions">
                <button type="button" disabled={retrying[type]} onClick={() => void retryExtraction(type)}>Retry extraction</button>
                <button type="button" onClick={() => document.querySelector<HTMLInputElement>(`input[data-pdf-type="${type}"]`)?.click()}>Re-upload PDF</button>
              </div>
            </div>
          </div>}
          <label className={`study-materials-file-picker ${isBusy ? "disabled" : ""}`}>
            <span>{uploading[type] ? "Uploading…" : url?.trim() ? "Replace PDF" : "Select PDF to upload"}</span>
            <input data-pdf-type={type} type="file" accept=".pdf,application/pdf" disabled={isBusy} onChange={(event) => void uploadPdf(type, event)} />
          </label>
        </article>;
      })}
    </div>
    <article className="study-materials-summary-job">
      <div>
        <h3>AI generated summary questions</h3>
        <p>Generate a named question bank from indexed course PDFs. Existing year-based banks stay unchanged.</p>
        {aiSummaryJob && <small className={`study-materials-job-state ${aiSummaryJob.status}`}>
          {aiSummaryJob.status === "complete" ? `${aiSummaryJob.generatedCount} questions · ${aiSummaryJob.aiProvider ?? "AI"}${aiSummaryJob.aiPriority && aiSummaryJob.aiPriority > 1 ? ` · fallback priority ${aiSummaryJob.aiPriority}` : ""}` : aiSummaryJob.error || `Status: ${aiSummaryJob.status}`}
        </small>}
      </div>
      <button type="button" className="study-materials-job-button primary" disabled={summaryGenerating || !hasIndexedText} onClick={() => void generateSummaryQuestions()}>{summaryGenerating ? "Generating…" : aiSummaryJob?.status === "complete" ? "Regenerate questions" : "Generate questions"}</button>
    </article>
    {deleteConfirm && <div className="study-materials-confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteConfirm(null); }} role="presentation">
      <section className="study-materials-confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="delete-pdf-confirm-title">
        <h2 id="delete-pdf-confirm-title">Delete {deleteConfirm === "material" ? "course material" : "summary"} PDF?</h2>
        <p>This removes the PDF and its search index. AI question banks already created stay unchanged.</p>
        <div className="study-materials-confirm-actions">
          <button type="button" className="secondary" onClick={() => setDeleteConfirm(null)}>Cancel</button>
          <button type="button" className="destructive" onClick={() => { const type = deleteConfirm; setDeleteConfirm(null); void deletePdf(type); }}>Delete PDF</button>
        </div>
      </section>
    </div>}
  </section>;
}
