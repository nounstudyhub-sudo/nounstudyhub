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
  const filteredCourses = useMemo(() => {
    const query = search.trim().toLowerCase();
    return courses
      .filter((course) => `${course.code} ${course.title}`.toLowerCase().includes(query))
      .sort((first, second) => first.code.localeCompare(second.code, undefined, { sensitivity: "base" }));
  }, [courses, search]);

  return <section className="study-materials-page">
    <div className="admin-section-intro">
      <div><h2>Study materials</h2><p>Upload or replace course PDFs and student summaries.</p></div>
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState<Record<MaterialType, boolean>>({ material: false, summary: false });
  const [deleting, setDeleting] = useState<Record<MaterialType, boolean>>({ material: false, summary: false });
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`)
      .then(readResponse)
      .then((data) => { if (active) setCourse(data.course); })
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
      if (!uploadResponse.ok) {
        throw new Error("Supabase Storage could not save the PDF. Check the bucket configuration and try again.");
      }

      await readResponse(await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/materials`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, url: signedData.publicUrl }),
      }));
      setCourse((current) => current ? { ...current, [type === "material" ? "materialPdfUrl" : "summaryPdfUrl"]: signedData.publicUrl } : current);
      setSuccess(`${type === "material" ? "Course material" : "Summary"} PDF saved.`);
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
      setSuccess(`${type === "material" ? "Course material" : "Summary"} PDF deleted.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the PDF.");
    } finally {
      setDeleting((current) => ({ ...current, [type]: false }));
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

  return <section className="study-materials-page">
    <button className="study-materials-back" type="button" onClick={onBack}>← All study materials</button>
    <div className="study-materials-detail-heading"><span className="study-materials-course-mark">{course.code.slice(0, 1)}</span><div><h2>{course.code}</h2><p>{course.title}</p></div></div>
    {error && <p className="study-materials-error" role="alert">{error}</p>}
    {success && <p className="study-materials-success" role="status">{success}</p>}
    <div className="study-materials-upload-grid">
      {pdfSections.map(({ type, title, field }) => {
        const url = course[field];
        const isBusy = uploading[type] || deleting[type];
        return <article className="study-materials-upload-card" key={type}>
          <div className="study-materials-upload-title"><span aria-hidden="true">▤</span><div><h3>{title}</h3><p>PDF only · one file per course</p></div></div>
          {url?.trim() ? <div className="study-materials-current-file">
            <span className="study-materials-check" aria-label="PDF uploaded">✓</span>
            <div className="study-materials-file-links"><strong>PDF uploaded</strong><a href={url} target="_blank" rel="noopener noreferrer">Preview / Download PDF ↗</a></div>
            <button type="button" className="study-materials-delete" disabled={isBusy} onClick={() => void deletePdf(type)}>{deleting[type] ? "Deleting…" : "Delete"}</button>
          </div> : <p className="study-materials-no-file">No file uploaded yet — Select PDF to upload</p>}
          <label className={`study-materials-file-picker ${isBusy ? "disabled" : ""}`}>
            <span>{uploading[type] ? "Uploading…" : url?.trim() ? "Replace PDF" : "Select PDF to upload"}</span>
            <input type="file" accept=".pdf,application/pdf" disabled={isBusy} onChange={(event) => void uploadPdf(type, event)} />
          </label>
        </article>;
      })}
    </div>
  </section>;
}
