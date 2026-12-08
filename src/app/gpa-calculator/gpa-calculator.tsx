"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Trash2, X } from "lucide-react";
import {
  calculateGpaTotals,
  compareGpa,
  formatGpa,
  formatGpaChange,
  formatGpaMiddleDot,
  getAcademicStanding,
  gradeForScore,
  type GpaCourse,
} from "@/lib/gpa";
import styles from "./gpa-calculator.module.css";

type CourseOption = { id: string; code: string; title: string };
type Semester = {
  id: string;
  semester_name: string;
  courses: GpaCourse[];
  semester_gpa: number;
  total_credits: number;
  total_points: number;
  created_at: string;
  updated_at: string;
};
type DraftCourse = {
  key: string;
  courseCode: string;
  courseTitle: string;
  creditUnit: string;
  score: string;
};

const semesterOptions = [
  "100L First Semester",
  "100L Second Semester",
  "200L First Semester",
  "200L Second Semester",
  "300L First Semester",
  "300L Second Semester",
  "400L First Semester",
  "400L Second Semester",
  "500L First Semester",
  "500L Second Semester",
];

function freshDraft(key: string): DraftCourse {
  return { key, courseCode: "", courseTitle: "", creditUnit: "", score: "" };
}

async function requestJson<T>(method: "GET" | "POST" | "PUT" | "DELETE", body?: unknown): Promise<T> {
  const response = await fetch("/api/gpa/semesters", {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(payload.error || "Something went wrong. Please try again.");
  return payload;
}

export default function GpaCalculator({ courses }: { courses: CourseOption[] }) {
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [semesterName, setSemesterName] = useState("");
  const [drafts, setDrafts] = useState<DraftCourse[]>([freshDraft("course-1")]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState("");
  const [success, setSuccess] = useState("");
  const [openPickerId, setOpenPickerId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const nextRowNumber = useRef(2);
  const semesterCardRef = useRef<HTMLElement>(null);

  async function loadSemesters() {
    setLoading(true);
    setLoadError("");
    try {
      const data = await requestJson<{ semesters: Semester[] }>("GET");
      setSemesters(data.semesters);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load your saved semesters.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    requestJson<{ semesters: Semester[] }>("GET")
      .then((data) => { if (active) setSemesters(data.semesters); })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load your saved semesters.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const totals = useMemo(
    () => semesters.reduce((sum, semester) => ({
      credits: sum.credits + semester.total_credits,
      points: sum.points + semester.total_points,
    }), { credits: 0, points: 0 }),
    [semesters],
  );
  const standing = getAcademicStanding(totals.points, totals.credits);
  const latest = semesters[0];
  const previous = semesters[1];
  const lastDirection = latest && previous
    ? compareGpa(latest.total_points, latest.total_credits, previous.total_points, previous.total_credits)
    : 0;
  const chartSemesters = semesters.slice(0, 3).reverse();

  const evaluatedDrafts = useMemo(() => drafts.map((draft) => {
    const hasInput = Boolean(draft.courseCode || draft.creditUnit || draft.score.trim());
    const selectedCourse = courses.find((course) => course.code === draft.courseCode);
    const duplicate = Boolean(draft.courseCode && drafts.some(
      (other) => other.key !== draft.key && other.courseCode === draft.courseCode,
    ));
    const grade = draft.score.trim() ? gradeForScore(draft.score) : null;
    const validCredit = /^[1-6]$/.test(draft.creditUnit);
    const valid = Boolean(draft.courseCode && draft.courseTitle && validCredit && grade && !duplicate);
    const messages = [];
    if (hasInput || draft.courseCode) {
      if (!draft.courseCode) messages.push("Choose a course.");
      if (duplicate) messages.push("A course can only be added once per semester.");
      if (draft.courseCode && !validCredit) messages.push("Choose a credit unit from 1 to 6.");
      if (draft.courseCode && !draft.score.trim()) messages.push("Enter a score from 0 to 100.");
      else if (draft.score.trim() && !grade) messages.push("Scores must be from 0 to 100.");
    }
    return { draft, grade, valid, messages, selectedCourse };
  }), [courses, drafts]);

  const validCourses = useMemo(() => evaluatedDrafts
    .filter((entry) => entry.valid && entry.grade)
    .map(({ draft, grade }) => ({
      course_code: draft.courseCode,
      course_title: draft.courseTitle,
      credit_unit: Number(draft.creditUnit),
      score: grade!.score,
      grade: grade!.grade,
      grade_point: grade!.gradePoint,
    } satisfies GpaCourse)), [evaluatedDrafts]);
  const invalidEnteredRows = evaluatedDrafts.some((entry) => entry.messages.length > 0);
  const draftTotals = calculateGpaTotals(validCourses);
  const canSave = validCourses.length > 0 && !invalidEnteredRows && semesterOptions.includes(semesterName) && !saving && !loading;
  const comparisonSemesters = editingId ? semesters.filter((semester) => semester.id !== editingId) : semesters;
  const comparisonTotals = comparisonSemesters.reduce((sum, semester) => ({
    credits: sum.credits + semester.total_credits,
    points: sum.points + semester.total_points,
  }), { credits: 0, points: 0 });
  const newTotalCredits = comparisonTotals.credits + draftTotals.credits;
  const newTotalPoints = comparisonTotals.points + draftTotals.points;
  const newCgpa = newTotalCredits ? formatGpa(newTotalPoints, newTotalCredits) : "0.00";
  const cgpaChange = formatGpaChange(newTotalPoints, newTotalCredits, totals.points, totals.credits);

  function updateDraft(key: string, update: Partial<DraftCourse>) {
    setDrafts((current) => current.map((draft) => draft.key === key ? { ...draft, ...update } : draft));
    setSaveError("");
    setSuccess("");
  }

  function addCourse() {
    const key = `course-${nextRowNumber.current++}`;
    setDrafts((current) => [...current, freshDraft(key)]);
  }

  function removeCourse(key: string) {
    setDrafts((current) => current.length === 1 ? [freshDraft(`course-${nextRowNumber.current++}`)] : current.filter((draft) => draft.key !== key));
  }

  function resetForm(message = "") {
    setSemesterName("");
    setDrafts([freshDraft(`course-${nextRowNumber.current++}`)]);
    setEditingId(null);
    setOpenPickerId(null);
    setPickerSearch("");
    setSuccess(message);
    setSaveError("");
  }

  async function saveSemester() {
    if (!canSave) return;
    setSaving(true);
    setSaveError("");
    setSuccess("");
    const payload = {
      ...(editingId ? { id: editingId } : {}),
      semester_name: semesterName.trim(),
      courses: evaluatedDrafts.filter((entry) => entry.valid).map(({ draft }) => ({
        course_code: draft.courseCode,
        course_title: draft.courseTitle,
        credit_unit: Number(draft.creditUnit),
        score: draft.score,
      })),
    };
    try {
      const result = await requestJson<{ semester: Semester }>(editingId ? "PUT" : "POST", payload);
      setSemesters((current) => [
        result.semester,
        ...current.filter((semester) => semester.id !== result.semester.id),
      ].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
      resetForm(editingId ? "Semester updated successfully." : "Semester saved successfully.");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save your semester. Your entries are still here.");
    } finally {
      setSaving(false);
    }
  }

  function editSemester(semester: Semester) {
    setSemesterName(semesterOptions.includes(semester.semester_name) ? semester.semester_name : "");
    setDrafts(semester.courses.map((course, index) => ({
      key: `edit-${semester.id}-${index}`,
      courseCode: course.course_code,
      courseTitle: course.course_title,
      creditUnit: String(course.credit_unit),
      score: String(course.score),
    })));
    setEditingId(semester.id);
    setSuccess("");
    setSaveError("");
    semesterCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function deleteSemester(semester: Semester) {
    if (!window.confirm(`Delete "${semester.semester_name}"? This will recalculate your CGPA.`)) return;
    setDeletingId(semester.id);
    setSaveError("");
    try {
      await requestJson<{ deleted: boolean }>("DELETE", { id: semester.id });
      setSemesters((current) => current.filter((item) => item.id !== semester.id));
      if (editingId === semester.id) resetForm();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not delete this semester.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.heading}>
        <h1>GPA calculator</h1>
        <p>Add your results each semester. Your GPA and CGPA are saved and updated automatically.</p>
      </header>

      {loadError && <div className={styles.error} role="alert">{loadError}<button type="button" onClick={() => void loadSemesters()}>Retry</button></div>}

      {loading ? (
        <section className={`${styles.hero} ${styles.heroSkeleton}`} aria-label="Loading GPA summary">
          <span /><strong /><div><i /><i /><i /></div>
        </section>
      ) : (
        <section className={styles.hero} aria-label="Cumulative GPA summary">
          <div className={styles.heroTop}>
            <span>Cumulative CGPA</span>
            <span className={styles.standing}>{standing}</span>
          </div>
          <div className={styles.cgpa}>{formatGpaMiddleDot(totals.points, totals.credits)}</div>
          {chartSemesters.length > 0 && (
            <div
              className={styles.chart}
              role="img"
              aria-label={`Semester GPAs: ${chartSemesters.map((semester) => formatGpa(semester.total_points, semester.total_credits)).join(", ")}`}
            >
              {chartSemesters.map((semester, index) => {
                const gpa = semester.total_points / semester.total_credits;
                return (
                  <div className={styles.chartColumn} key={semester.id}>
                    <span className={styles.chartValue}>{formatGpa(semester.total_points, semester.total_credits)}</span>
                    <i
                      className={styles.chartBar}
                      style={{
                        height: `${Math.max(12, Math.min(60, gpa / 5 * 60))}px`,
                        opacity: index === chartSemesters.length - 1 ? 1 : chartSemesters.length === 2 ? 0.42 : index === 0 ? 0.3 : 0.42,
                      }}
                    />
                    <small>{semester.semester_name}</small>
                  </div>
                );
              })}
            </div>
          )}
          <div className={styles.stats}>
            <div><span>Semesters</span><strong>{semesters.length}</strong></div>
            <div><span>Credits</span><strong>{totals.credits}</strong></div>
            <div>
              <span>Last GPA</span>
              <strong className={lastDirection < 0 ? styles.lower : styles.lastGpa}>
                {latest ? formatGpa(latest.total_points, latest.total_credits) : "-"}
                {lastDirection > 0 ? <span aria-label="up from previous semester"> ↑</span> : lastDirection < 0 ? <span aria-label="down from previous semester"> ↓</span> : null}
              </strong>
            </div>
          </div>
        </section>
      )}

      <section className={styles.card} ref={semesterCardRef}>
        <div className={styles.cardHeading}>
          <div><h2>Add new semester’s results</h2><p>Enter your course results to calculate your GPA.</p></div>
          {editingId && <button className={styles.cancelEdit} type="button" onClick={() => resetForm()}>Cancel edit</button>}
        </div>
        <label className={styles.semesterLabel} htmlFor="semester-name">Select semester</label>
        <div className={styles.selectWrap}>
          <select id="semester-name" required value={semesterName} onChange={(event) => setSemesterName(event.target.value)}>
            <option value="" disabled>Select a semester</option>
            {semesterOptions.map((option) => <option value={option} key={option}>{option}</option>)}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </div>

        <div className={styles.courseRows}>
          {drafts.map((draft) => {
            const evaluated = evaluatedDrafts.find((entry) => entry.draft.key === draft.key);
            const selectedCourse = courses.find((course) => course.code === draft.courseCode);
            const filteredCourses = courses.filter((course) => {
              const isTaken = drafts.some((other) => other.key !== draft.key && other.courseCode === course.code);
              const search = pickerSearch.trim().toLowerCase();
              return !isTaken && (!search || `${course.code} ${course.title}`.toLowerCase().includes(search));
            }).slice(0, 10);
            const inputId = `course-picker-${draft.key}`;
            return (
              <article className={styles.courseRow} key={draft.key}>
                <div className={styles.courseTop}>
                  <div
                    className={styles.pickerWrap}
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setOpenPickerId((current) => current === draft.key ? null : current);
                      }
                    }}
                  >
                    <label htmlFor={inputId}>Course</label>
                    <input
                      id={inputId}
                      className={styles.textInput}
                      role="combobox"
                      aria-expanded={openPickerId === draft.key}
                      aria-controls={`${inputId}-options`}
                      aria-autocomplete="list"
                      autoComplete="off"
                      placeholder="Search course code or title"
                      value={openPickerId === draft.key
                        ? pickerSearch
                        : selectedCourse ? `${selectedCourse.code} · ${selectedCourse.title}` : draft.courseTitle ? `${draft.courseCode} · ${draft.courseTitle}` : ""}
                      onFocus={() => { setOpenPickerId(draft.key); setPickerSearch(""); }}
                      onKeyDown={(event) => { if (event.key === "Escape") setOpenPickerId(null); }}
                      onChange={(event) => {
                        setPickerSearch(event.target.value);
                        setOpenPickerId(draft.key);
                        updateDraft(draft.key, { courseCode: "", courseTitle: "" });
                      }}
                    />
                    {openPickerId === draft.key && (
                      <div className={styles.courseOptions} id={`${inputId}-options`} role="listbox" aria-label="Available courses">
                        {filteredCourses.length ? filteredCourses.map((course) => (
                          <button
                            type="button"
                            role="option"
                            aria-selected={draft.courseCode === course.code}
                            key={course.id}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                              updateDraft(draft.key, { courseCode: course.code, courseTitle: course.title });
                              setOpenPickerId(null);
                              setPickerSearch("");
                            }}
                          >
                            <strong>{course.code}</strong><span>{course.title}</span>
                          </button>
                        )) : <p>{courses.length ? "No matching courses." : "No courses are available yet."}</p>}
                      </div>
                    )}
                  </div>
                  <button
                    className={styles.removeCourse}
                    type="button"
                    aria-label={`Remove ${draft.courseCode || "empty"} course`}
                    onClick={() => removeCourse(draft.key)}
                  ><X size={18} aria-hidden="true" /></button>
                </div>

                <div className={styles.courseFields}>
                  <div>
                    <label htmlFor={`credit-${draft.key}`}>Credit unit</label>
                    <div className={styles.selectWrap}>
                      <select id={`credit-${draft.key}`} value={draft.creditUnit} onChange={(event) => updateDraft(draft.key, { creditUnit: event.target.value })}>
                        <option value="">Select</option>
                        {[1, 2, 3, 4, 5, 6].map((unit) => <option value={unit} key={unit}>{unit} unit{unit > 1 ? "s" : ""}</option>)}
                      </select><ChevronDown size={14} aria-hidden="true" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor={`score-${draft.key}`}>Score (0-100)</label>
                    <input
                      className={styles.textInput}
                      id={`score-${draft.key}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      max="100"
                      step="any"
                      value={draft.score}
                      onChange={(event) => updateDraft(draft.key, { score: event.target.value })}
                      placeholder="e.g. 72"
                    />
                  </div>
                  <div>
                    <span className={styles.fieldLabel}>Grade</span>
                    <output className={styles.gradeBadge} aria-live="polite">
                      {evaluated?.grade ? `${evaluated.grade.grade} · ${evaluated.grade.gradePoint.toFixed(2)}` : "—"}
                    </output>
                  </div>
                </div>
                {evaluated?.messages.map((message) => <p className={styles.rowError} key={message}>{message}</p>)}
              </article>
            );
          })}
        </div>
        {!validCourses.length && !invalidEnteredRows && <p className={styles.rowError}>No valid courses yet. Complete one course to enable saving.</p>}
        {!semesterOptions.includes(semesterName) && <p className={styles.rowError}>Select a semester.</p>}

        <button className={styles.addCourse} type="button" onClick={addCourse}><Plus size={17} aria-hidden="true" /> Add course</button>
      </section>

      <section className={styles.card}>
        <div className={styles.resultsHeading}><h2>Live results</h2><span>Updates as you enter scores</span></div>
        <div className={styles.resultTiles}>
          <div><span>SEMESTER GPA</span><strong>{formatGpa(draftTotals.points, draftTotals.credits)}</strong></div>
          <div><span>CREDITS</span><strong>{draftTotals.credits}</strong></div>
        </div>
        <div className={styles.newCgpa}>
          <div><span>NEW CGPA</span><strong>{newCgpa}</strong></div>
          <p>{cgpaChange} · {newTotalCredits} credits</p>
        </div>
        {saveError && <p className={styles.errorMessage} role="alert">{saveError}</p>}
        {success && <p className={styles.successMessage} role="status"><Check size={16} aria-hidden="true" />{success}</p>}
        <button className={styles.saveButton} type="button" disabled={!canSave} onClick={() => void saveSemester()}>
          {saving ? "Saving…" : editingId ? "Update semester" : "Save this semester"}
        </button>
      </section>

      <section className={styles.card}>
        <div className={styles.savedHeading}><h2>Saved semesters</h2><span>{semesters.length} saved</span></div>
        {loading ? (
          <div className={styles.savedSkeleton} aria-label="Loading saved semesters"><i /><i /><i /></div>
        ) : semesters.length ? (
          <div className={styles.savedList}>
            {semesters.map((semester) => (
              <article className={styles.savedRow} key={semester.id}>
                <div className={styles.savedInfo}>
                  <strong>{semester.semester_name}</strong>
                  <span>{semester.total_credits} credits</span>
                </div>
                <div className={styles.savedActions}>
                  <strong className={styles.savedGpa}>GPA {formatGpa(semester.total_points, semester.total_credits)}</strong>
                  <div>
                    <button type="button" onClick={() => editSemester(semester)}>Edit</button>
                    <span aria-hidden="true">·</span>
                    <button type="button" disabled={deletingId === semester.id} onClick={() => void deleteSemester(semester)}>
                      {deletingId === semester.id ? "Deleting…" : <><Trash2 size={13} aria-hidden="true" /> Delete</>}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : loadError ? null : (
          <p className={styles.emptyState}>No semesters saved yet. Add your first semester above.</p>
        )}
      </section>
    </div>
  );
}
