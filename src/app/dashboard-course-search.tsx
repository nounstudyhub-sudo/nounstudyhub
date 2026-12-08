"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CourseStudyMaterials } from "./study-material-actions";
import styles from "./dashboard-course-search.module.css";

type Course = CourseStudyMaterials & {
  id: string;
  code: string;
  title: string;
  description: string;
  questionCount: number;
};

export function normalizeCourseSearchText(value: string) {
  return value.toLocaleLowerCase().replace(/[_\-\s]+/g, "");
}

function getCourseTone(code: string) {
  if (code.startsWith("ECO")) return "course-icon-blue";
  if (code.startsWith("ACC")) return "course-icon-purple";
  if (code.startsWith("MTH")) return "course-icon-yellow";
  return "course-icon-green";
}

export default function DashboardCourseSearch({ courses }: { courses: Course[] }) {
  const router = useRouter();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const normalizedQuery = normalizeCourseSearchText(debouncedQuery);
  const matchingCourses = useMemo(() => {
    if (!normalizedQuery) return [];
    return courses
      .filter((course) => normalizeCourseSearchText(`${course.code} ${course.title}`).includes(normalizedQuery))
      .sort((first, second) => first.title.localeCompare(second.title, undefined, { sensitivity: "base" }))
      .slice(0, 6);
  }, [courses, normalizedQuery]);
  const results = query === debouncedQuery ? matchingCourses : [];
  const allResultsHref = `/courses/all?q=${encodeURIComponent(query.trim())}`;
  const activeDescendant = highlightedIndex >= 0 && results[highlightedIndex]
    ? `${listboxId}-option-${highlightedIndex}`
    : undefined;

  const closeDropdown = useCallback(() => {
    setOpen(false);
    setHighlightedIndex(-1);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 120);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) closeDropdown();
    };
    const onSidebarOpen = () => closeDropdown();
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("student-sidebar-open", onSidebarOpen);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("student-sidebar-open", onSidebarOpen);
    };
  }, [closeDropdown]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      closeDropdown();
      return;
    }

    if (event.key === "ArrowDown" && open && results.length) {
      event.preventDefault();
      setHighlightedIndex((current) => current < 0 ? 0 : (current + 1) % results.length);
    } else if (event.key === "ArrowUp" && open && results.length) {
      event.preventDefault();
      setHighlightedIndex((current) => current < 0 ? results.length - 1 : (current - 1 + results.length) % results.length);
    } else if (event.key === "Home" && open && results.length) {
      event.preventDefault();
      setHighlightedIndex(0);
    } else if (event.key === "End" && open && results.length) {
      event.preventDefault();
      setHighlightedIndex(results.length - 1);
    } else if (event.key === "Enter" && open && query.trim()) {
      event.preventDefault();
      const selected = results[highlightedIndex];
      closeDropdown();
      router.push(selected ? `/courses/${encodeURIComponent(selected.id)}` : allResultsHref);
    }
  }

  return (
    <div
      ref={wrapperRef}
      className={styles.wrapper}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) closeDropdown();
      }}
    >
      <div className={styles.searchBar}>
        <Search className={styles.searchIcon} aria-hidden="true" size={19} />
        <input
          ref={inputRef}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder="Search your courses"
          aria-label="Search your courses"
          role="combobox"
          aria-expanded={open && Boolean(query.trim())}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeDescendant}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlightedIndex(-1);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
        {query && (
          <button
            type="button"
            className={styles.clearButton}
            aria-label="Clear search"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              setQuery("");
              setDebouncedQuery("");
              setHighlightedIndex(-1);
              setOpen(true);
              inputRef.current?.focus();
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        id={listboxId}
        className={styles.resultsPanel}
        role="listbox"
        aria-label="Course search results"
        hidden={!open || !query.trim()}
        onPointerDown={(event) => event.preventDefault()}
      >
        {query !== debouncedQuery ? (
          <div className={styles.noResults} role="status">Searching courses…</div>
        ) : results.length ? (
          <>
            {results.map((course, index) => (
              <Link
                key={course.id}
                id={`${listboxId}-option-${index}`}
                href={`/courses/${encodeURIComponent(course.id)}`}
                role="option"
                aria-selected={highlightedIndex === index}
                className={`${styles.resultRow}${highlightedIndex === index ? ` ${styles.highlighted}` : ""}`}
                onClick={closeDropdown}
              >
                <span className={`course-icon ${getCourseTone(course.code)}`}>{course.code.slice(0, 1)}</span>
                <span className={styles.resultText}>
                  <strong>{course.code}</strong>
                  <small>{course.title}</small>
                </span>
              </Link>
            ))}
            <Link className={styles.allResults} href={allResultsHref} onClick={closeDropdown}>
              See all results for &quot;{query.trim()}&quot; <span aria-hidden="true">→</span>
            </Link>
          </>
        ) : (
          <div className={styles.noResults}>
            {query === debouncedQuery && <p role="status">No courses match &quot;{query.trim()}&quot;</p>}
            {query === debouncedQuery && <Link href="/courses/all" onClick={closeDropdown}>Browse all courses</Link>}
          </div>
        )}
      </div>
    </div>
  );
}
