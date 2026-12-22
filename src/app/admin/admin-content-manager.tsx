'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BookOpen, CalendarDays, ChevronDown, ChevronRight, ListChecks, MoreHorizontal, Plus, Search, Sparkles, Upload, X } from "lucide-react";
import "./admin-content.css";
import { TrashIcon } from "../student-data-views";
import QuestionImportSheet from "./question-import-sheet";
import { getImportErrorMessage } from "@/lib/question-csv";
import { normalizeStudyMarkdown } from "@/lib/markdown-headings";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";

type Section = "courses" | "summaries" | "questions";
type Course = { id: string; code: string; title: string; description: string; moduleCount: number; unitCount: number; questionCount: number };
type Module = { id: string; title: string; position: number; unitCount: number; status?: "draft" | "published" | "rejected"; source?: "ai" | "manual"; coverage?: unknown; needsReview?: unknown[] };
type Unit = { id: string; title: string; content: string; blocks?: unknown[]; status?: "draft" | "published" | "rejected"; source?: "ai" | "manual"; coverage?: unknown; needsReview?: unknown[] };
type Bank = { id: string; year: number | null; name?: string; source?: string; questionCount: number };
type BankQuestion = { id: string; question: string; questionType: "MCQ" | "FBQ" | "TF"; optionA?: string | null; optionB?: string | null; optionC?: string | null; optionD?: string | null; correctAnswer: string; explanation?: string | null };
type BankDetail = { bank: Bank; questions: BankQuestion[]; page: number; pageSize: number; total: number };
type Dialog = { mode: "add" | "edit" | "view"; unit?: Unit };
type CourseFilter = "all" | "with-questions" | "no-questions";

async function adminRequest(url: string, options?: RequestInit) {
  const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) } });
  redirectOnAdminUnauthorized(response);
  const data = await response.json();
  if (!response.ok) throw new Error(getImportErrorMessage(data, "The request could not be completed."));
  return data;
}

export default function AdminContentManager({ section, notify }: { section: Section; notify: (message: string) => void }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseListLoading, setCourseListLoading] = useState(true);
  const [courseListError, setCourseListError] = useState("");
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState<CourseFilter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [modules, setModules] = useState<Module[]>([]);
  const [selectedModule, setSelectedModule] = useState<Module | null>(null);
  const [selectedModuleToDelete, setSelectedModuleToDelete] = useState<Module | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [bankDetail, setBankDetail] = useState<BankDetail | null>(null);
  const [selectedBankToDelete, setSelectedBankToDelete] = useState<Bank | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [moduleTitle, setModuleTitle] = useState("");
  const [unitForm, setUnitForm] = useState({ title: "", content: "" });
  const [courseForm, setCourseForm] = useState({ code: "", title: "", description: "" });
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [showQuestionImport, setShowQuestionImport] = useState(false);
  const [questionSheetYear, setQuestionSheetYear] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [summaryBatch, setSummaryBatch] = useState<{ status: string; counts?: { modules: number; units: number; needsReview: number }; progress?: unknown; error?: string } | null>(null);

  async function refreshCourses() {
    const data = await adminRequest("/api/admin/courses");
    setCourses(data.courses);
    setCourseListError("");
    setSelectedCourse((current) => current ? data.courses.find((course: Course) => course.id === current.id) ?? current : current);
  }

  const loadCourseList = useCallback(async () => {
    setCourseListLoading(true);
    setCourseListError("");
    try {
      const data = await adminRequest("/api/admin/courses");
      setCourses(data.courses);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load courses.";
      setCourseListError(message);
    } finally {
      setCourseListLoading(false);
    }
  }, []);

  async function refreshAfterSave(message: string, refresh: () => Promise<void>) {
    try {
      await refresh();
      notify(message);
    } catch (error) {
      notify(`${message} The save succeeded, but the list refresh failed: ${error instanceof Error ? error.message : "Please reload."}`);
    }
  }

  async function runMutation(operation: () => Promise<void>, fallback: string) {
    if (saving) return;
    setSaving(true);
    try { await operation(); }
    catch (error) { notify(error instanceof Error ? error.message : fallback); }
    finally { setSaving(false); }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCourseList();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCourseList]);

  useEffect(() => {
    const message = window.sessionStorage.getItem("adminCourseToast");
    if (message) {
      window.sessionStorage.removeItem("adminCourseToast");
      notify(message);
    }
  }, [notify]);

  const sortedCourses = useMemo(() => [...courses].sort((a, b) => a.code.localeCompare(b.code) || a.title.localeCompare(b.title)), [courses]);
  const matchingCourses = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sortedCourses.filter((course) => {
      const matchesSearch = !query || `${course.code} ${course.title}`.toLowerCase().includes(query);
      const matchesFilter = courseFilter === "all"
        || (courseFilter === "with-questions" && course.questionCount > 0)
        || (courseFilter === "no-questions" && course.questionCount === 0);
      return matchesSearch && matchesFilter;
    });
  }, [courseFilter, search, sortedCourses]);

  async function openCourse(course: Course) {
    setSearchOpen(false);
    setBusy(true);
    try {
      if (section === "summaries") {
        const data = await adminRequest(`/api/admin/summaries?course=${course.id}`);
        setSummaryBatch(data.batch ?? null);
        setModules(data.modules?.map((module: Module & { units?: Unit[] }) => ({
          ...module,
          unitCount: module.units?.length ?? 0,
        })) ?? []);
      }
      if (section === "questions") {
        const data = await adminRequest(`/api/admin/questions?courseId=${course.id}`);
        setBanks(data.banks);
        setBankDetail(null);
        setBankDetail(null);
      }
      setSelectedCourse(course);
      setSelectedModule(null);
    } catch (error) { notify(error instanceof Error ? error.message : "Could not load course content."); }
    finally { setBusy(false); }
  }

  async function openModule(module: Module) {
    setBusy(true);
    try {
      const data = await adminRequest(`/api/admin/summaries?moduleId=${module.id}`);
      setUnits(data.summaries);
      setSelectedModule(module);
    } catch (error) { notify(error instanceof Error ? error.message : "Could not load units."); }
    finally { setBusy(false); }
  }

  async function generateSummaryDrafts() {
    if (!selectedCourse) return;
    await runMutation(async () => {
      const data = await adminRequest("/api/admin/summaries/generate", {
        method: "POST",
        body: JSON.stringify({ courseId: selectedCourse.id }),
      });
      setSummaryBatch(data.batch);
      notify("Summary draft generation started.");
      const refreshed = await adminRequest(`/api/admin/summaries?course=${selectedCourse.id}`);
      setSummaryBatch(refreshed.batch ?? null);
      setModules(refreshed.modules?.map((module: Module & { units?: Unit[] }) => ({ ...module, unitCount: module.units?.length ?? 0 })) ?? []);
    }, "Could not start summary generation.");
  }

  async function approveSummaryDrafts() {
    if (!selectedCourse) return;
    await runMutation(async () => {
      const data = await adminRequest("/api/admin/summaries/approve", {
        method: "POST",
        body: JSON.stringify({ courseId: selectedCourse.id }),
      });
      setSummaryBatch((current) => current ? { ...current, status: "approved" } : current);
      notify(`${data.notifiedStudents ?? 0} student notification${data.notifiedStudents === 1 ? "" : "s"} sent.`);
      await refreshCourses();
    }, "Could not approve summary drafts.");
  }

  async function rejectSummaryDrafts() {
    if (!selectedCourse || !window.confirm("Reject the generated summary drafts?")) return;
    await runMutation(async () => {
      await adminRequest("/api/admin/summaries/reject", {
        method: "POST",
        body: JSON.stringify({ courseId: selectedCourse.id }),
      });
      setSummaryBatch((current) => current ? { ...current, status: "failed" } : current);
      notify("Summary drafts rejected.");
      await refreshCourses();
    }, "Could not reject summary drafts.");
  }

  function backToCourses() {
    setSelectedCourse(null);
    setSelectedModule(null);
    setShowQuestionImport(false);
    setSearch("");
  }

  async function createCourse(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runMutation(async () => {
      const data = await adminRequest("/api/admin/courses", { method: "POST", body: JSON.stringify(courseForm) });
      setCourses((current) => [...current, { ...data.course, moduleCount: 0, unitCount: 0, questionCount: 0 }].sort((a, b) => `${a.code} ${a.title}`.localeCompare(`${b.code} ${b.title}`)));
      setCourseForm({ code: "", title: "", description: "" });
      setShowCourseForm(false);
      await refreshAfterSave("Course created successfully.", refreshCourses);
    }, "Could not create course.");
  }

  async function createModule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCourse) return;
    await runMutation(async () => {
      const data = await adminRequest("/api/admin/modules", { method: "POST", body: JSON.stringify({ courseId: selectedCourse.id, title: moduleTitle }) });
      setModules((current) => [...current, { ...data.module, unitCount: 0 }].sort((a, b) => a.position - b.position));
      setModuleTitle("");
      setDialog(null);
      await refreshAfterSave("Module added.", async () => {
        const modulesData = await adminRequest(`/api/admin/modules?courseId=${selectedCourse.id}`);
        setModules(modulesData.modules);
        await refreshCourses();
      });
    }, "Could not add module.");
  }

  async function deleteModule() {
    if (!selectedModuleToDelete || saving) return;
    const moduleToDelete = selectedModuleToDelete;
    await runMutation(async () => {
      await adminRequest(`/api/admin/modules?id=${moduleToDelete.id}`, { method: "DELETE" });
      setModules((current) => current.filter((item) => item.id !== moduleToDelete.id));
      await refreshAfterSave("Module deleted.", async () => {
        const data = await adminRequest(`/api/admin/modules?courseId=${selectedCourse?.id}`);
        setModules(data.modules);
        await refreshCourses();
      });
      setSelectedModuleToDelete(null);
    }, "Could not delete module.");
  }

  async function saveUnit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedModule || !dialog) return;
    const mode = dialog.mode;
    await runMutation(async () => {
      const data = await adminRequest("/api/admin/summaries", {
        method: mode === "edit" ? "PATCH" : "POST",
        body: JSON.stringify({ ...(dialog.mode === "edit" ? { id: dialog.unit?.id } : { moduleId: selectedModule.id }), ...unitForm }),
      });
      const saved = data as { summary: Unit };
      setUnits((current) => mode === "edit" ? current.map((unit) => unit.id === saved.summary.id ? saved.summary : unit) : [...current, saved.summary]);
      setDialog(null);
      await refreshAfterSave(mode === "edit" ? "Unit updated." : "Unit added.", async () => {
        const unitsData = await adminRequest(`/api/admin/summaries?moduleId=${selectedModule.id}`);
        setUnits(unitsData.summaries);
        await refreshCourses();
      });
    }, "Could not save unit.");
  }

  async function deleteUnit(unit: Unit) {
    if (!window.confirm(`Delete “${unit.title}”?`)) return;
    await runMutation(async () => {
      await adminRequest(`/api/admin/summaries?id=${unit.id}`, { method: "DELETE" });
      setUnits((current) => current.filter((item) => item.id !== unit.id));
      await refreshAfterSave("Unit deleted.", refreshCourses);
    }, "Could not delete unit.");
  }

  async function refreshAfterQuestionImport(message: string) {
    notify(message);
    if (!selectedCourse) return;
    try {
      const bankData = await adminRequest(`/api/admin/questions?courseId=${selectedCourse.id}`);
      setBanks(bankData.banks);
      await refreshCourses();
    } catch (error) {
      notify(`Import succeeded, but the question list could not refresh: ${error instanceof Error ? error.message : "Please reload."}`);
    }
  }

  async function showQuestionBank(bank: Bank, page = 1) {
    setBusy(true);
    try {
      const data = await adminRequest(`/api/admin/questions?bankId=${bank.id}&page=${page}`);
      setBankDetail(data);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not load question bank.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteBank() {
    if (!selectedBankToDelete || saving) return;
    const bank = selectedBankToDelete;
    setSaving(true);
    try {
      await adminRequest(`/api/admin/questions?id=${bank.id}`, { method: "DELETE" });
      setBanks((current) => current.filter((item) => item.id !== bank.id));
      setBankDetail((current) => current?.bank.id === bank.id ? null : current);
      await refreshAfterSave("Question bank deleted.", refreshCourses);
      setSelectedBankToDelete(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete question bank.");
    } finally {
      setSaving(false);
    }
  }

  const heading = section === "courses" ? "Course library" : section === "summaries" ? "Course summaries" : "Questions";

  return <section className={`admin-content-manager${section === "courses" ? " admin-course-library" : ""}`} aria-busy={saving}>
    {saving && <div className="admin-saving-status" role="status">Saving changes…</div>}
    <fieldset className="admin-manager-fieldset" disabled={saving}>
    {!selectedCourse ? section === "questions" ? <QuestionCourseList
      courses={courses}
      loading={courseListLoading}
      error={courseListError}
      search={search}
      onSearchChange={setSearch}
      onOpen={(course) => void openCourse(course)}
      onRetry={() => void loadCourseList()}
    /> : <>
      <div className="admin-section-intro admin-manager-heading">
        <div><h2>{heading}</h2><p>{section === "courses" ? "Tap a course to manage its modules, units and questions." : "Choose a course to organise its modules and study units."}</p></div>
        {section === "courses" && <button onClick={() => setShowCourseForm((value) => !value)}>{showCourseForm ? "Cancel" : "+ Add Course"}</button>}
      </div>
      <div className={`admin-course-picker${section === "courses" ? " summary-search admin-course-library-search" : ""}`}>
        {section === "courses" ? <Search size={18} aria-hidden="true" /> : <label htmlFor="course-search">Search courses</label>}
        <input id="course-search" aria-label="Search by course code or name" role="combobox" aria-autocomplete="list" aria-controls="admin-course-suggestions" aria-expanded={searchOpen} value={search} onFocus={() => setSearchOpen(true)} onChange={(event) => { setSearch(event.target.value); setSearchOpen(true); }} onKeyDown={(event) => { if (event.key === "Escape") setSearchOpen(false); if (event.key === "Enter" && matchingCourses[0]) { event.preventDefault(); if (section !== "courses") void openCourse(matchingCourses[0]); else setSearchOpen(false); } }} placeholder="Search by course code or name" autoComplete="off" />
        {searchOpen && <div id="admin-course-suggestions" className="admin-course-suggestions" role="listbox">{matchingCourses.slice(0, 8).map((course) => <button type="button" role="option" aria-selected={false} key={course.id} onMouseDown={(event) => event.preventDefault()} onClick={() => section === "courses" ? setSearchOpen(false) : void openCourse(course)}><strong>{course.code}</strong><span>{course.title}</span></button>)}{!matchingCourses.length && <span className="admin-empty">No results found</span>}</div>}
      </div>
      {section === "courses" && <div className="admin-course-library-filters summary-filter-row" role="group" aria-label="Filter courses">
        {([
          ["all", "All", courses.length],
          ["with-questions", "With questions", courses.filter((course) => course.questionCount > 0).length],
          ["no-questions", "No questions", courses.filter((course) => course.questionCount === 0).length],
        ] as const).map(([value, label, count]) => <button type="button" key={value} aria-pressed={courseFilter === value} className={courseFilter === value ? "active" : ""} onClick={() => setCourseFilter(value)}>{label}<span>{count}</span></button>)}
      </div>}
      {showCourseForm && <form className="admin-create-form" onSubmit={createCourse}><div><label>Course code<input required maxLength={20} value={courseForm.code} onChange={(event) => setCourseForm({ ...courseForm, code: event.target.value })} placeholder="ECO231" /></label><label>Course title<input required maxLength={160} value={courseForm.title} onChange={(event) => setCourseForm({ ...courseForm, title: event.target.value })} placeholder="Introduction to Economics" /></label><label>Description<input value={courseForm.description} onChange={(event) => setCourseForm({ ...courseForm, description: event.target.value })} placeholder="Short course description" /></label></div><button type="submit">Save course</button></form>}
      {section === "courses" ? <div className="admin-course-list admin-course-library-list">
        {courseListLoading ? <div className="admin-course-library-skeletons" role="status" aria-label="Loading courses">{[0, 1, 2].map((item) => <div key={item}/>)}</div>
          : courseListError ? <div className="admin-course-library-error" role="alert">{courseListError}<button type="button" onClick={() => void loadCourseList()}>Retry</button></div>
            : matchingCourses.map((course) => <Link className="admin-course-library-card" href={`/admin/courses/${course.id}`} key={course.id}>
              <span className="admin-course-library-copy"><strong>{course.code}</strong><b>{course.title}</b><small>{course.moduleCount} modules · {course.unitCount} units</small></span>
              <span className={`admin-course-question-pill${course.questionCount ? "" : " empty"}`}>{course.questionCount ? `${course.questionCount} questions` : "No questions"}</span>
              <ChevronRight className="admin-course-library-chevron" size={19} aria-hidden="true"/>
            </Link>)}
        {!courseListLoading && !courseListError && !matchingCourses.length && <div className="admin-course-library-empty">{search.trim() ? "No courses match your search." : "No courses found."}</div>}
      </div> : <div className="admin-course-list">{matchingCourses.map((course) => <article className="admin-course-row" key={course.id}>
        <button className="admin-course-row-main" onClick={() => void openCourse(course)}><strong>{course.code} {course.title}</strong><small>{section === "summaries" ? `${course.moduleCount} modules · ${course.unitCount} units` : `${course.questionCount} questions`}</small></button>
      </article>)}{!matchingCourses.length && <div className="admin-empty">No courses found.</div>}</div>}
      {section === "courses" && !courseListLoading && !courseListError && <p className="admin-course-library-footer">Showing {matchingCourses.length} of {courses.length} courses</p>}
    </> : <>
      <button className={section === "questions" ? "admin-question-back-pill" : "admin-text-back"} onClick={selectedModule ? () => setSelectedModule(null) : section === "questions" && bankDetail ? () => setBankDetail(null) : backToCourses}><ChevronRight size={14} className="admin-question-back-chevron" aria-hidden="true" />{selectedModule ? selectedCourse.code : section === "questions" && bankDetail ? "Question banks" : "All courses"}</button>
      {section === "questions" && bankDetail ? <div className="admin-question-bank-detail-heading">
        <div><span>QUESTION BANK</span><h2>{bankDetail.bank.name || (bankDetail.bank.year ? `${bankDetail.bank.year} questions` : "AI-generated practice questions")}</h2><p>{bankDetail.total.toLocaleString("en-US")} questions · {bankDetail.bank.source === "ai_summary" ? "AI-generated" : "Past questions"} · {selectedCourse.code}</p></div>
        <button type="button" className="admin-icon-button admin-delete-button" aria-label="Delete question bank" title="Delete question bank" onClick={() => setSelectedBankToDelete(bankDetail.bank)}><TrashIcon/></button>
      </div> : section === "questions" ? <div className="admin-question-course-detail-heading">
        <div className="admin-question-course-detail-copy">
          <span>{selectedCourse.code}</span>
          <h2>{selectedCourse.title}</h2>
          <div className="admin-question-course-chips">
            <span><ListChecks size={14} aria-hidden="true" />{selectedCourse.questionCount.toLocaleString("en-US")} {selectedCourse.questionCount === 1 ? "question" : "questions"}</span>
            <span>{banks.length} {banks.length === 1 ? "bank" : "banks"}</span>
          </div>
        </div>
        <button type="button" className="admin-question-add-button" onClick={() => { setQuestionSheetYear(undefined); setShowQuestionImport(true); }}><Plus size={17}/> Add questions</button>
      </div> : <div className="admin-section-intro admin-manager-heading"><div><h2>{selectedCourse.code} {selectedCourse.title}{selectedModule ? ` / ${selectedModule.title}` : ""}</h2><p>{selectedModule ? `${units.length} units` : `${modules.length} modules · ${selectedCourse.unitCount} units`}</p></div>
        {section === "summaries" && !selectedModule && <div className="admin-row-actions">
          <button type="button" onClick={() => void generateSummaryDrafts()}>Generate drafts</button>
          {summaryBatch?.status === "ready_for_review" && <><button type="button" onClick={() => void approveSummaryDrafts()}>Approve all</button><button type="button" onClick={() => void rejectSummaryDrafts()}>Reject</button></>}
        </div>}
        {section === "summaries" && !selectedModule && <button onClick={() => setDialog({ mode: "add" })}>+ Add Module</button>}
        {section === "summaries" && selectedModule && <button onClick={() => { setUnitForm({ title: "", content: "" }); setDialog({ mode: "add" }); }}>+ Add Unit</button>}
      </div>}
      {busy && <div className="admin-empty">Loading…</div>}
      {section === "summaries" && summaryBatch && <div className="admin-empty">Batch: {summaryBatch.status}{summaryBatch.counts ? ` · ${summaryBatch.counts.modules} modules · ${summaryBatch.counts.units} units · ${summaryBatch.counts.needsReview} need review` : ""}{summaryBatch.error ? ` · ${summaryBatch.error}` : ""}</div>}
      {section === "summaries" && !selectedModule && <div className="admin-course-list">{modules.map((module, index) => <article className="admin-course-row" key={module.id}><button className="admin-course-row-main" onClick={() => void openModule(module)}><strong>{index + 1}. {module.title}</strong><small>{module.unitCount} units · {module.status ?? "published"}{module.source === "ai" ? " · AI" : ""}</small></button><button className="admin-icon-button admin-delete-button" aria-label={`Delete module ${module.title}`} title="Delete module" onClick={() => setSelectedModuleToDelete(module)}><TrashIcon/></button></article>)}{!modules.length && <div className="admin-empty">No modules added yet.</div>}</div>}
      {section === "summaries" && selectedModule && <div className="admin-course-list">{units.map((unit, index) => <article className="admin-course-row" key={unit.id}><button className="admin-course-row-main" onClick={() => setDialog({ mode: "view", unit })}><strong>{index + 1}. {unit.title}</strong><small>{unit.status ?? "published"}{unit.source === "ai" ? " · AI" : ""}{unit.needsReview?.length ? ` · ${unit.needsReview.length} review notes` : ""}</small></button><div className="admin-row-actions"><button className="admin-icon-button" aria-label={`Edit ${unit.title}`} title="Edit unit" onClick={() => { setUnitForm({ title: unit.title, content: unit.content }); setDialog({ mode: "edit", unit }); }}>✎</button><button className="admin-icon-button admin-delete-button" aria-label={`Delete ${unit.title}`} title="Delete unit" onClick={() => void deleteUnit(unit)}><TrashIcon/></button></div></article>)}{!units.length && <div className="admin-empty">No units added yet.</div>}</div>}
      {section === "questions" && <>
        {bankDetail ? <div className="admin-question-bank-question-list">
          {bankDetail.questions.map((question, index) => {
            const correct = question.questionType === "FBQ"
              ? question.correctAnswer
              : question[`option${question.correctAnswer}` as "optionA" | "optionB" | "optionC" | "optionD"];
            return <article key={question.id}>
              <span>{question.questionType} · {(bankDetail.page - 1) * bankDetail.pageSize + index + 1}</span>
              <h3>{question.question}</h3>
              {question.questionType !== "FBQ" && <div className="admin-question-bank-options">{(["A", "B", "C", "D"] as const).map((letter) => {
                const option = question[`option${letter}`];
                return option ? <span className={question.correctAnswer === letter ? "correct" : ""} key={letter}><b>{letter}.</b> {option}</span> : null;
              })}</div>}
              <p><strong>Correct answer:</strong> {correct || question.correctAnswer}</p>
              {question.explanation && <small>{question.explanation}</small>}
            </article>;
          })}
          {!bankDetail.questions.length && <div className="admin-empty">This question bank is empty.</div>}
          {bankDetail.total > bankDetail.pageSize && <div className="admin-question-bank-pagination">
            <button type="button" disabled={bankDetail.page <= 1 || busy} onClick={() => void showQuestionBank(bankDetail.bank, bankDetail.page - 1)}><ChevronRight size={15} /> Previous</button>
            <span>Page {bankDetail.page} of {Math.ceil(bankDetail.total / bankDetail.pageSize)}</span>
            <button type="button" disabled={bankDetail.page >= Math.ceil(bankDetail.total / bankDetail.pageSize) || busy} onClick={() => void showQuestionBank(bankDetail.bank, bankDetail.page + 1)}>Next <ChevronRight size={15} /></button>
          </div>}
        </div> : <div id="admin-question-banks" className="admin-question-bank-list">
          <h3>Question banks</h3>
          <div className="admin-question-bank-card">
            {banks.map((bank) => {
              const bankTitle = bank.year ? String(bank.year) : bank.name || "AI practice";
              return <article className="admin-question-bank-row" key={bank.id}>
                <button type="button" className="admin-question-bank-open" onClick={() => void showQuestionBank(bank)} aria-label={`Open ${bankTitle} question bank`}>
                  <span className={`admin-question-bank-icon${bank.year ? "" : " ai"}`}>
                    {bank.year ? <CalendarDays size={18} aria-hidden="true" /> : <><Sparkles size={16} aria-hidden="true" /><b>AI</b></>}
                  </span>
                  <span className="admin-question-bank-row-copy">
                    <strong>{bankTitle}</strong>
                    <small>{bank.questionCount.toLocaleString("en-US")} {bank.questionCount === 1 ? "question" : "questions"}</small>
                  </span>
                </button>
                {bank.year && <button type="button" className="admin-question-bank-add-more" onClick={() => { setQuestionSheetYear(bank.year ?? undefined); setShowQuestionImport(true); }}><Plus size={14}/> Add more</button>}
                <details className="admin-question-bank-menu">
                  <summary aria-label={`More options for ${bankTitle}`} title="More options"><MoreHorizontal size={19} aria-hidden="true" /></summary>
                  <div><button type="button" onClick={(event) => { setSelectedBankToDelete(bank); event.currentTarget.closest("details")?.removeAttribute("open"); }}>Delete bank</button></div>
                </details>
                <button type="button" className="admin-question-bank-chevron" aria-label={`View ${bankTitle} questions`} onClick={() => void showQuestionBank(bank)}><ChevronRight size={19} aria-hidden="true" /></button>
              </article>;
            })}
            {!banks.length && <div className="admin-question-bank-empty"><span><BookOpen size={20}/></span><strong>No question banks yet</strong><p>Add questions manually or import a CSV question bank.</p></div>}
          </div>
        </div>}
      </>}
    </>}
    {dialog && <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}><section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="admin-modal-title"><button className="admin-modal-close" aria-label="Close dialog" onClick={() => setDialog(null)}>×</button>
      {dialog.mode === "view" ? <>
        <h2 id="admin-modal-title">{dialog.unit?.title}</h2>
        <div className="admin-unit-content"><ReactMarkdown remarkPlugins={[remarkGfm]}>{normalizeStudyMarkdown(dialog.unit?.content ?? "")}</ReactMarkdown></div>
        <button className="admin-modal-submit" type="button" onClick={() => setDialog(null)}>Close</button>
      </> : section === "summaries" && selectedModule ? <form onSubmit={saveUnit}>
        <h2 id="admin-modal-title">{dialog.mode === "edit" ? "Edit unit" : "Add unit"}</h2>
        <label>Unit Title<input required maxLength={180} value={unitForm.title} onChange={(event) => setUnitForm({ ...unitForm, title: event.target.value })} /></label>
        <label>Unit Contents<textarea required rows={10} value={unitForm.content} onChange={(event) => setUnitForm({ ...unitForm, content: event.target.value })} /></label>
        <button className="admin-modal-submit" type="submit">Save Unit</button>
      </form> : <form onSubmit={createModule}>
        <h2 id="admin-modal-title">Add module</h2>
        <label>Module title<input required maxLength={160} autoFocus value={moduleTitle} onChange={(event) => setModuleTitle(event.target.value)} placeholder="e.g. Introduction to Business" /></label>
        <button className="admin-modal-submit" type="submit">Save Module</button>
      </form>}
    </section></div>}
    </fieldset>
    {section === "questions" && selectedCourse && showQuestionImport && <QuestionImportSheet
      course={selectedCourse}
      banks={banks}
      initialYear={questionSheetYear}
      onClose={() => setShowQuestionImport(false)}
      onImported={refreshAfterQuestionImport}
      onViewBank={showQuestionBank}
    />}
    {selectedModuleToDelete && <div className="admin-modal-backdrop admin-delete-modal-backdrop" onMouseDown={(event) => { if (!saving && event.target === event.currentTarget) setSelectedModuleToDelete(null); }}>
      <section className="admin-modal admin-delete-confirm-modal admin-module-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-module-title" aria-describedby="delete-module-description" aria-busy={saving}>
        <h2 id="delete-module-title">Delete “{selectedModuleToDelete.title}” and all its units?</h2>
        <p id="delete-module-description">This action cannot be undone.</p>
        <div className="admin-delete-confirm-actions">
          <button type="button" className="admin-delete-confirm-cancel" disabled={saving} onClick={() => setSelectedModuleToDelete(null)}>Cancel</button>
          <button type="button" className="admin-delete-confirm-submit" disabled={saving} onClick={() => void deleteModule()}>{saving && <span className="admin-delete-spinner" aria-hidden="true" />}{saving ? "Deleting…" : "Delete"}</button>
        </div>
      </section>
    </div>}
    {selectedBankToDelete && <div className="admin-modal-backdrop" onMouseDown={(event) => { if (!saving && event.target === event.currentTarget) setSelectedBankToDelete(null); }}>
      <section className="admin-modal admin-delete-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-bank-title" aria-describedby="delete-bank-description">
        <h2 id="delete-bank-title">Delete {selectedBankToDelete.name || (selectedBankToDelete.year ? `${selectedBankToDelete.year} question` : "AI-generated question")} bank and all its questions?</h2>
        <p id="delete-bank-description">This action cannot be undone.</p>
        <div className="admin-delete-confirm-actions">
          <button type="button" className="admin-delete-confirm-cancel" disabled={saving} onClick={() => setSelectedBankToDelete(null)}>Cancel</button>
          <button type="button" className="admin-delete-confirm-submit" disabled={saving} onClick={() => void deleteBank()}>{saving ? "Deleting…" : "Delete"}</button>
        </div>
      </section>
    </div>}
  </section>;
}

type QuestionCourseFilter = "all" | "has-questions" | "empty";
type QuestionCourseSort = "az" | "most" | "fewest";

function normalizeQuestionCourseSearch(value: string) {
  return value.toLowerCase().replace(/_/g, "").replace(/\s+/g, " ").trim();
}

function QuestionCourseList({ courses, loading, error, search, onSearchChange, onOpen, onRetry }: {
  courses: Course[];
  loading: boolean;
  error: string;
  search: string;
  onSearchChange: (value: string) => void;
  onOpen: (course: Course) => void;
  onRetry: () => void;
}) {
  const [filter, setFilter] = useState<QuestionCourseFilter>("all");
  const [sort, setSort] = useState<QuestionCourseSort>("az");
  const [sortOpen, setSortOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function closeSortMenu(event: PointerEvent) {
      if (event.target instanceof Node && !sortMenuRef.current?.contains(event.target)) setSortOpen(false);
    }
    function closeSortMenuOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setSortOpen(false);
    }
    document.addEventListener("pointerdown", closeSortMenu);
    document.addEventListener("keydown", closeSortMenuOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeSortMenu);
      document.removeEventListener("keydown", closeSortMenuOnEscape);
    };
  }, []);

  const numberFormat = new Intl.NumberFormat("en-US");
  const normalizedSearch = normalizeQuestionCourseSearch(search);
  const matchingSearch = courses.filter((course) => !normalizedSearch
    || normalizeQuestionCourseSearch(`${course.code} ${course.title}`).includes(normalizedSearch));
  const hasQuestionsCount = matchingSearch.filter((course) => course.questionCount > 0).length;
  const emptyCount = matchingSearch.length - hasQuestionsCount;
  const filteredCourses = matchingSearch.filter((course) => filter === "all"
    || (filter === "has-questions" ? course.questionCount > 0 : course.questionCount === 0));
  const alphabetical = (first: Course, second: Course) => `${first.code} ${first.title}`.localeCompare(`${second.code} ${second.title}`);
  const displayedCourses = [...filteredCourses].sort((first, second) => {
    if (sort === "most") return second.questionCount - first.questionCount || alphabetical(first, second);
    if (sort === "fewest") return first.questionCount - second.questionCount || alphabetical(first, second);
    return alphabetical(first, second);
  });
  const totalQuestions = courses.reduce((total, course) => total + course.questionCount, 0);
  const sortLabels: Record<QuestionCourseSort, string> = { az: "A–Z", most: "Most questions", fewest: "Fewest questions" };
  const filterOptions: { key: QuestionCourseFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: matchingSearch.length },
    { key: "has-questions", label: "Has questions", count: hasQuestionsCount },
    { key: "empty", label: "Empty", count: emptyCount },
  ];

  function clearFilters() {
    onSearchChange("");
    setFilter("all");
    setSort("az");
    setSortOpen(false);
  }

  return <section className="admin-question-course-list" aria-busy={loading}>
    <header className="admin-question-list-heading">
      <h2>Questions</h2>
      <p>Choose a course to manage its past-question years.</p>
    </header>

    <div className="admin-question-summary" aria-label="Course and question totals">
      <div className="admin-question-summary-tile">
        <span className="admin-question-summary-icon courses"><BookOpen size={17} aria-hidden="true" /></span>
        <strong>{numberFormat.format(courses.length)}</strong><small>Courses</small>
      </div>
      <div className="admin-question-summary-tile">
        <span className="admin-question-summary-icon questions"><ListChecks size={17} aria-hidden="true" /></span>
        <strong>{numberFormat.format(totalQuestions)}</strong><small>Questions</small>
      </div>
    </div>

    <div className="admin-question-search-wrap">
      <Search size={17} className="admin-question-search-icon" aria-hidden="true" />
      <input type="search" value={search} onChange={(event) => onSearchChange(event.target.value)} placeholder="Search by course code or name" aria-label="Search by course code or name" />
      {search && <button type="button" className="admin-question-search-clear" onClick={() => onSearchChange("")} aria-label="Clear course search" title="Clear search"><X size={16} aria-hidden="true" /></button>}
    </div>

    <div className="admin-question-filter-bar">
      <div className="admin-question-filter-scroll" role="group" aria-label="Filter courses by question availability">
        {filterOptions.map((option) => <button
          type="button"
          key={option.key}
          className={`admin-question-filter${filter === option.key ? " active" : ""}`}
          aria-pressed={filter === option.key}
          onClick={() => setFilter(option.key)}
        ><span>{option.label} {numberFormat.format(option.count)}</span></button>)}
      </div>
      <div className="admin-question-sort" ref={sortMenuRef}>
        <button type="button" className="admin-question-sort-trigger" aria-haspopup="menu" aria-expanded={sortOpen} onClick={() => setSortOpen((open) => !open)}>
          {sortLabels[sort]} <ChevronDown size={14} aria-hidden="true" />
        </button>
        {sortOpen && <div className="admin-question-sort-menu" role="menu" aria-label="Sort courses">
          {(["az", "most", "fewest"] as const).map((option) => <button type="button" role="menuitemradio" aria-checked={sort === option} key={option} onClick={() => {
            setSort(option);
            setSortOpen(false);
          }}>{sortLabels[option]}</button>)}
        </div>}
      </div>
    </div>

    {error && <div className="admin-question-list-error" role="alert"><span>{error}</span><button type="button" onClick={onRetry}>Retry</button></div>}

    {loading
      ? <div className="admin-question-card-grid" role="status" aria-label="Loading courses">{Array.from({ length: 6 }, (_, index) => <div className="admin-question-course-skeleton" key={index} aria-hidden="true"><span /><i /><i /><b /></div>)}</div>
      : error
        ? null
        : displayedCourses.length
        ? <div className="admin-question-card-grid">{displayedCourses.map((course) => {
          const isEmpty = course.questionCount === 0;
          return <Link
            href="/admin/questions"
            className={`admin-question-course-card${isEmpty ? " empty" : ""}`}
            key={course.id}
            aria-label={`${isEmpty ? "Upload questions for" : "Manage questions for"} ${course.code} ${course.title}`}
            onClick={(event) => {
              event.preventDefault();
              onOpen(course);
            }}
          >
            <span className="admin-question-course-main">
              <span className="admin-question-course-tile">{course.code.slice(0, 1)}</span>
              <span className="admin-question-course-heading">
                <strong>{course.code}</strong>
                <span>{course.title}</span>
              </span>
              <ChevronRight className="admin-question-course-chevron" size={18} aria-hidden="true" />
            </span>
            <span className="admin-question-course-footer">
              {isEmpty
                ? <><span className="admin-question-empty-pill">No questions yet</span><span className="admin-question-upload-cta"><Upload size={14} aria-hidden="true" />Upload questions</span></>
                : <span className="admin-question-count-pill"><ListChecks size={13} aria-hidden="true" />{numberFormat.format(course.questionCount)} questions</span>}
            </span>
          </Link>;
        })}</div>
        : <div className="admin-question-no-results">
            {courses.length ? <><p>No courses match your search</p><button type="button" onClick={clearFilters}>Clear filters</button></> : <p>No courses are available yet.</p>}
          </div>}
  </section>;
}
