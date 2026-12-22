"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Info, LockKeyhole, Search, X } from "lucide-react";
import "./study-material-actions.css";
import styles from "./study-materials.module.css";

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

export function StudyMaterialActions({ course, variant }: { course: CourseStudyMaterials; variant?: "course-card" | "library-card" }) {
  const isCourseCard = variant === "course-card";
  const isLibraryCard = variant === "library-card";
  const documents = [
    { label: "Course Material", url: course.materialPdfUrl, available: course.hasMaterialPdf, type: "material" as const },
    { label: "Summary", url: course.summaryPdfUrl, available: course.hasSummaryPdf, type: "summary" as const },
  ];

  return <div className={`student-material-actions${isCourseCard ? " course-card-material-actions" : ""}${isLibraryCard ? ` ${styles.materialActions}` : ""}`} aria-label="Study materials">
    {documents.map(({ label, url, available: reportedAvailable, type }) => {
      const available = Boolean((reportedAvailable ?? Boolean(url?.trim())) && course.id);
      const next = course.code ? `/courses/${encodeURIComponent(course.code)}` : "/courses";
      const signUpHref = `/signup?next=${encodeURIComponent(next)}`;
      if (available && !course.isAuthenticated) {
        return isCourseCard ? (
          <Link
            className={`course-card-download-btn public-course-card-download-btn available${label === "Summary" ? " course-card-summary" : ""}`}
            href="/signup"
            key={label}
            title={`Create a free account to download the ${label} PDF`}
            aria-label={`Create a free account to download the ${label} PDF`}
          >
            <span className="course-card-download-label">
              <span className="course-card-download-arrow" aria-hidden="true">↓</span>
              <span>{label === "Course Material" ? "Course material" : label}</span>
            </span>
          </Link>
        ) : isLibraryCard ? (
          <Link
            className={`${styles.downloadButton} ${styles.available} ${label === "Summary" ? styles.summary : ""}`}
            href={signUpHref}
            key={label}
            title={`Create a free account to download the ${label} PDF`}
            aria-label={`Create a free account to download the ${label} PDF`}
          >
            <Download size={14} aria-hidden="true" />
            <span>{label === "Course Material" ? "Course material" : label}</span>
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
          ? `course-card-download-btn${!course.isAuthenticated ? " public-course-card-download-btn" : ""} ${available ? "available" : "unavailable"}${label === "Summary" ? " course-card-summary" : ""}`
          : isLibraryCard
            ? `${styles.downloadButton} ${available ? styles.available : styles.unavailable} ${label === "Summary" ? styles.summary : ""}`
          : `student-material-action ${available ? "available" : "unavailable"}`}
        type="button"
        key={label}
        disabled={!available}
        title={available ? `Open ${label.toLowerCase()} PDF` : "Study material not uploaded yet."}
        aria-label={isLibraryCard && !available ? `${label === "Course Material" ? "Course material" : label} unavailable` : available ? `Open ${label} PDF` : `${label} unavailable. Study material not uploaded yet.`}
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
        ) : isLibraryCard ? (
          <>
            <span className={styles.downloadLabel}>
              {available && <Download size={14} aria-hidden="true" />}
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

function normalizeMaterialsSearch(value: string) {
  return value.toLocaleLowerCase().replace(/_/g, "");
}

export function StudentStudyMaterialsPanel({ compactTop = false }: { compactTop?: boolean }) {
  const [courses, setCourses] = useState<Array<CourseStudyMaterials & { id: string; code: string; title: string; favorite?: boolean }>>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "pdfs" | "saved">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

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
  }, [retryCount]);

  const savedCount = courses.filter((course) => course.favorite).length;
  const pdfCount = courses.filter((course) => Boolean(course.hasMaterialPdf || course.materialPdfUrl?.trim() || course.hasSummaryPdf || course.summaryPdfUrl?.trim())).length;
  const searchTerm = normalizeMaterialsSearch(search.trim());
  const filteredCourses = useMemo(() => courses.filter((course) => {
    if (filter === "pdfs" && !(course.hasMaterialPdf || course.materialPdfUrl?.trim() || course.hasSummaryPdf || course.summaryPdfUrl?.trim())) return false;
    if (filter === "saved" && !course.favorite) return false;
    return normalizeMaterialsSearch(`${course.code} ${course.title}`).includes(searchTerm);
  }), [courses, filter, searchTerm]);
  const count = new Intl.NumberFormat("en").format;

  const retry = useCallback(() => {
    setError("");
    setLoading(true);
    setRetryCount((current) => current + 1);
  }, []);

  return <>
      <div className={`${styles.panel}${compactTop ? ` ${styles.compactTop}` : ""}`}>
      <header className={styles.header}>
        <div className={styles.eyebrow}>STUDENT LIBRARY</div>
        <h1>Study materials</h1>
        <p>Open the available course material and summary PDFs.</p>
      </header>
      <div className={styles.copyrightNote}>
        <Info size={16} aria-hidden="true" />
        <p>Materials belong to their respective owners and are shared only to make studying easier. <Link href="/copyright">Read our copyright notice</Link></p>
      </div>
      <label className={styles.search}>
        <Search size={18} aria-hidden="true" />
        <span className={styles.visuallyHidden}>Search by course code or title</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by course code or title" aria-label="Search by course code or title" />
        {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search"><X size={16} aria-hidden="true" /></button>}
      </label>
      <div className={styles.filters} role="group" aria-label="Filter study materials" aria-live="polite">
        {([
          ["all", "All courses", courses.length],
          ["pdfs", "With PDFs", pdfCount],
          ["saved", "Saved", savedCount],
        ] as const).map(([value, label, total]) => <button
          type="button"
          key={value}
          aria-pressed={filter === value}
          className={filter === value ? styles.filterSelected : ""}
          onClick={() => setFilter(value)}
        ><span>{label} {count(total)}</span></button>)}
      </div>
      {loading ? <div className={styles.grid} role="status" aria-label="Loading study materials">
        {Array.from({ length: 4 }, (_, index) => <div className={styles.skeletonCard} key={index}><span /><span /><span /><i /></div>)}
      </div> : error ? <div className={styles.errorState} role="alert"><p>{error}</p><button type="button" onClick={retry}>Retry</button></div>
        : filteredCourses.length ? <div className={styles.grid}>
          {filteredCourses.map((course) => <article className={styles.card} key={course.id}>
            <div className={styles.cardHeading}>
              <span className={styles.letterTile}>{course.code.slice(0, 1)}</span>
              <div><strong>{course.code}</strong><h2>{course.title}</h2></div>
            </div>
            <StudyMaterialActions course={course} variant="library-card" />
          </article>)}
        </div> : <div className={styles.emptyState}>
          {search.trim() ? <><h2>No courses match your search</h2><button type="button" onClick={() => setSearch("")}>Clear search</button></>
            : filter === "saved" && !savedCount ? <><h2>You haven&apos;t saved any courses yet</h2><Link href="/courses">Browse all courses</Link></>
            : filter === "pdfs" && !pdfCount ? <h2>No PDFs have been uploaded yet.</h2>
                : <h2>No courses found.</h2>}
        </div>}
      </div>
  </>;
}
