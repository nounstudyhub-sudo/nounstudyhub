"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import "./study-materials.css";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";

type MaterialType = "material" | "summary";
type Course = {
  id: string;
  code: string;
  title: string;
  materialPdfUrl?: string;
  summaryPdfUrl?: string;
};
type ExtractionJob = {
  kind: MaterialType;
  sourceUrl: string;
  status: "pending" | "processing" | "complete" | "failed" | "no_text";
  attempts: number;
  pageCount: number;
  extractedChars: number;
  chunkCount: number;
  error?: string | null;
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

export default function StudyMaterialsOverview({ courses, onOpen }: { courses: Course[]; onOpen: (courseId: string) => void }) {
  const [search, setSearch] = useState("");
  const [providerHealth, setProviderHealth] = useState<ProviderHealth[] | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState("");
  const [backfillRunning, setBackfillRunning] = useState(false);
  const [backfillStatus, setBackfillStatus] = useState("");
  const filteredCourses = useMemo(() => {
    const query = search.trim().toLowerCase();
    return courses
      .filter((course) => `${course.code} ${course.title}`.toLowerCase().includes(query))
      .sort((first, second) => first.code.localeCompare(second.code, undefined, { sensitivity: "base" }));
  }, [courses, search]);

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
    const targets = courses.flatMap((course) => [
      ...(course.summaryPdfUrl?.trim() ? [{ courseId: course.id, code: course.code, type: "summary" as const }] : []),
      ...(course.materialPdfUrl?.trim() ? [{ courseId: course.id, code: course.code, type: "material" as const }] : []),
    ]);
    if (!targets.length) {
      setBackfillStatus("No uploaded course PDFs need indexing.");
      return;
    }
    setBackfillRunning(true);
    let completed = 0;
    const failures: string[] = [];
    for (const [index, target] of targets.entries()) {
      setBackfillStatus(`Indexing ${target.code} ${target.type} PDF (${index + 1}/${targets.length})…`);
      try {
        await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(target.courseId)}/materials/retry`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: target.type }),
        }));
        completed += 1;
      } catch (cause) {
        failures.push(`${target.code} ${target.type}: ${cause instanceof Error ? cause.message : "request failed"}`);
      }
    }
    setBackfillStatus(`Backfill finished: ${completed} indexed${failures.length ? `; ${failures.length} failed (${failures.join(", ")})` : ""}.`);
    setBackfillRunning(false);
  }

  return <section className="study-materials-page">
    <div className="admin-section-intro">
      <div><h2>Study materials</h2><p>Upload or replace course PDFs and student summaries.</p></div>
    </div>
    <div className="study-materials-health">
      <div><strong>AI provider health</strong><small>Checks provider credentials, model availability, and response access.</small></div>
      <button type="button" className="study-materials-job-button" disabled={healthLoading} onClick={() => void checkProviderHealth()}>{healthLoading ? "Checking…" : "Check providers"}</button>
      <button type="button" className="study-materials-job-button" disabled={backfillRunning} onClick={() => void backfillPdfText()}>{backfillRunning ? "Backfill running…" : "Backfill PDF indexes"}</button>
      {healthError && <p className="study-materials-error" role="alert">{healthError}</p>}
      {backfillStatus && <p className="study-materials-backfill-status" role="status">{backfillStatus}</p>}
      {providerHealth && <ul aria-live="polite">{providerHealth.map((provider) => <li key={provider.provider}>
        <span className={`study-materials-health-dot ${provider.ok ? "ok" : "bad"}`} />
        <strong>{provider.provider}</strong>
        <span>{provider.configured ? provider.model : provider.error}</span>
        <small>{provider.ok ? `${provider.latencyMs} ms` : provider.error || "Unavailable"}</small>
      </li>)}</ul>}
    </div>
    <label className="study-materials-search">
      <span aria-hidden="true">⌕</span>
      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by course code or title" aria-label="Search courses" />
    </label>
    <div className="study-materials-list">
      {filteredCourses.map((course) => <button type="button" className="study-materials-course" key={course.id} onClick={() => onOpen(course.id)}>
        <span className="study-materials-course-mark">{course.code.slice(0, 1)}</span>
        <span className="study-materials-course-info"><strong>{course.code}</strong><small>{course.title}</small></span>
        <span className={`study-materials-badge ${course.summaryPdfUrl?.trim() ? "has-file" : "no-file"}`}>Summary: {course.summaryPdfUrl?.trim() ? "Available" : "Missing"}</span>
        <span className={`study-materials-badge ${course.materialPdfUrl?.trim() ? "has-file" : "no-file"}`}>Course Material: {course.materialPdfUrl?.trim() ? "Available" : "Missing"}</span>
        <span className="study-materials-open" aria-hidden="true">→</span>
      </button>)}
      {!filteredCourses.length && <p className="study-materials-empty">{search.trim() ? "No courses match your search." : "No courses available yet."}</p>}
    </div>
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

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`)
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

  async function uploadPdf(type: MaterialType, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf") || (file.type && file.type !== "application/pdf")) {
      setError("Select a PDF file to upload.");
      return;
    }
    setError("");
    setSuccess("");
    setUploading((current) => ({ ...current, [type]: true }));
    try {
      const signedData = await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      }));
      const uploadResponse = await fetch(signedData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/pdf", "x-upsert": "true" },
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
            <div className="study-materials-file-links"><strong>PDF uploaded</strong><a href={url} target="_blank" rel="noopener noreferrer">Preview / Download PDF ↗</a></div>
            <button type="button" className="study-materials-delete" disabled={isBusy} onClick={() => void deletePdf(type)}>{deleting[type] ? "Deleting…" : "Delete"}</button>
          </div> : <p className="study-materials-no-file">No file uploaded yet — Select PDF to upload</p>}
          {url?.trim() && <div className="study-materials-extraction">
            <div>
              <strong>Text extraction: {job?.status ?? "not indexed"}</strong>
              <small>{job?.status === "complete" ? `${job.pageCount} pages · ${job.chunkCount} searchable chunks` : job?.error || "Build a searchable text index to ground practice questions."}</small>
            </div>
            {job?.status !== "complete" && <button type="button" className="study-materials-job-button" disabled={isBusy || retrying[type] || job?.status === "processing"} onClick={() => void retryExtraction(type)}>{retrying[type] ? "Indexing…" : job?.status === "failed" || job?.status === "no_text" ? "Retry extraction" : "Build text index"}</button>}
          </div>}
          <label className={`study-materials-file-picker ${isBusy ? "disabled" : ""}`}>
            <span>{uploading[type] ? "Uploading…" : url?.trim() ? "Replace PDF" : "Select PDF to upload"}</span>
            <input type="file" accept=".pdf,application/pdf" disabled={isBusy} onChange={(event) => void uploadPdf(type, event)} />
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
  </section>;
}
