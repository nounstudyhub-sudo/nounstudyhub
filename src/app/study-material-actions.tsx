"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import "./study-material-actions.css";

export type CourseStudyMaterials = {
  id?: string;
  code?: string;
  materialPdfUrl?: string | null;
  summaryPdfUrl?: string | null;
  hasMaterialPdf?: boolean;
  hasSummaryPdf?: boolean;
  isAuthenticated?: boolean;
};

function openPdf(courseId: string | undefined, type: "material" | "summary") {
  if (!courseId) return;
  const params = new URLSearchParams({ courseId, type });
  window.open(`/api/study-materials/download?${params.toString()}`, "_blank", "noopener,noreferrer");
}

export function StudyMaterialActions({ course, variant }: { course: CourseStudyMaterials; variant?: "course-card" }) {
  const isCourseCard = variant === "course-card";
  const documents = [
    { label: "Course Material", url: course.materialPdfUrl, available: course.hasMaterialPdf, type: "material" as const },
    { label: "Summary", url: course.summaryPdfUrl, available: course.hasSummaryPdf, type: "summary" as const },
  ];

  return <div className={`student-material-actions${isCourseCard ? " course-card-material-actions" : ""}`} aria-label="Study materials">
    {documents.map(({ label, url, available: reportedAvailable, type }) => {
      const available = Boolean((reportedAvailable ?? Boolean(url?.trim())) && course.id);
      const next = course.code ? `/courses/${encodeURIComponent(course.code)}` : "/courses";
      const signUpHref = `/signup?next=${encodeURIComponent(next)}`;
      if (available && !course.isAuthenticated) {
        return isCourseCard ? (
          <Link
            className={`course-card-download-btn available sign-in-to-download${label === "Summary" ? " course-card-summary" : ""}`}
            href={signUpHref}
            key={label}
            title={`Create a free account to download the ${label} PDF`}
            aria-label={`Create a free account to download the ${label} PDF`}
          >
            <span className="course-card-download-label"><LockKeyhole size={12} aria-hidden="true"/><span>Create free account</span></span>
          </Link>
        ) : (
          <Link
            className="student-material-action available student-material-auth-link"
            href={signUpHref}
            key={label}
            title={`Create a free account to download the ${label} PDF`}
            aria-label={`Create a free account to download the ${label} PDF`}
          >
            <span>{label}</span>
            <strong><LockKeyhole size={11} aria-hidden="true"/> Create account</strong>
          </Link>
        );
      }

      return <button
        className={isCourseCard
          ? `course-card-download-btn ${available ? "available" : "unavailable"}${label === "Summary" ? " course-card-summary" : ""}`
          : `student-material-action ${available ? "available" : "unavailable"}`}
        type="button"
        key={label}
        disabled={!available}
        title={available ? `Open ${label.toLowerCase()} PDF` : "Study material not uploaded yet."}
        aria-label={available ? `Open ${label} PDF` : `${label} unavailable. Study material not uploaded yet.`}
        onClick={() => openPdf(course.id, type)}
      >
        {isCourseCard ? (
          <>
            <span className="course-card-download-label">
              {available && <span className="course-card-download-arrow" aria-hidden="true">↓</span>}
              <span>{label === "Course Material" ? "Course material" : label}</span>
            </span>
            {!available && <small>Unavailable</small>}
          </>
        ) : (
          <>
            <span>{label}</span>
            <strong>{available ? "Download PDF ↗" : "Unavailable"}</strong>
          </>
        )}
      </button>;
    })}
  </div>;
}

export function StudentStudyMaterialsPage() {
  return <div className="landing-page student-materials-library">
    <nav className="public-nav container">
      <Link className="brand" href="/"><span className="brand-mark">N</span><span>NounStudyHub</span></Link>
      <div className="nav-actions"><Link className="button button-secondary" href="/courses">All courses</Link></div>
    </nav>
    <main className="container">
      <StudentStudyMaterialsPanel />
    </main>
  </div>;
}

export function StudentStudyMaterialsPanel() {
  const [courses, setCourses] = useState<Array<CourseStudyMaterials & { id: string; code: string; title: string }>>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/courses", { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json() as { courses?: typeof courses; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load study materials.");
        if (!Array.isArray(data.courses)) throw new Error("The course list response was invalid.");
        return data.courses;
      })
      .then(setCourses)
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Could not load study materials.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const filteredCourses = useMemo(() => courses
    .filter((course) => `${course.code} ${course.title}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((first, second) => first.code.localeCompare(second.code, undefined, { sensitivity: "base" })), [courses, search]);

  return <>
      <header className="student-materials-header">
        <div className="eyebrow">STUDENT LIBRARY</div>
        <h1>Study materials</h1>
        <p>Open the available course material and summary PDFs.</p>
      </header>
      <label className="student-materials-search"><span aria-hidden="true">⌕</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by course code or title" aria-label="Search courses" /></label>
      {loading ? <p className="student-materials-message" role="status">Loading study materials…</p>
        : error ? <p className="student-materials-error" role="alert">{error}</p>
          : filteredCourses.length ? <div className="student-materials-list">
            {filteredCourses.map((course) => <article className="student-materials-course" key={course.id}>
              <div className="student-materials-course-heading"><span className="course-icon course-icon-green">{course.code.slice(0, 1)}</span><div><strong>{course.code}</strong><small>{course.title}</small></div></div>
              <StudyMaterialActions course={course} />
            </article>)}
          </div> : <p className="student-materials-message">{search.trim() ? "No courses match your search." : "No study materials are available yet."}</p>}
  </>;
}
