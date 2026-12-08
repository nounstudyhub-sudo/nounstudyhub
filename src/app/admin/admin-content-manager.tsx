'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BookOpen, ChevronDown, ChevronRight, ListChecks, Search, Upload, X } from "lucide-react";
import "./admin-content.css";
import { TrashIcon } from "../student-data-views";
import csvPrompt from "./question-csv-prompt";
import { getImportErrorMessage, QUESTION_CSV_HEADERS, stringifyQuestionCsv } from "@/lib/question-csv";
import { normalizeStudyMarkdown } from "@/lib/markdown-headings";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";

type Section = "courses" | "summaries" | "questions";
type Course = { id: string; code: string; title: string; description: string; moduleCount: number; unitCount: number; questionCount: number };
type Module = { id: string; title: string; position: number; unitCount: number };
type Unit = { id: string; title: string; content: string };
type Bank = { id: string; year: number; questionCount: number };
type Dialog = { mode: "add" | "edit" | "view"; unit?: Unit };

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
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [modules, setModules] = useState<Module[]>([]);
  const [selectedModule, setSelectedModule] = useState<Module | null>(null);
  const [selectedModuleToDelete, setSelectedModuleToDelete] = useState<Module | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [selectedBankToDelete, setSelectedBankToDelete] = useState<Bank | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [moduleTitle, setModuleTitle] = useState("");
  const [unitForm, setUnitForm] = useState({ title: "", content: "" });
  const [courseForm, setCourseForm] = useState({ code: "", title: "", description: "" });
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [showQuestionImport, setShowQuestionImport] = useState(false);
  const [questionMode, setQuestionMode] = useState<"single" | "bulk">("bulk");
  const [singleQuestion, setSingleQuestion] = useState({ question: "", questionType: "MCQ" as "MCQ" | "FBQ" | "TF", optionA: "", optionB: "", optionC: "", optionD: "", correctAnswer: "A", explanation: "" });
  const [questionYear, setQuestionYear] = useState(String(new Date().getFullYear()));
  const [csv, setCsv] = useState("");
  const [questionImportErrors, setQuestionImportErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [convertingPdf, setConvertingPdf] = useState(false);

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

  const sortedCourses = useMemo(() => [...courses].sort((a, b) => `${a.code} ${a.title}`.localeCompare(`${b.code} ${b.title}`)), [courses]);
  const matchingCourses = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return sortedCourses;
    return sortedCourses.filter((course) => `${course.code} ${course.title}`.toLowerCase().includes(query)).sort((first, second) => {
      const firstStartsWith = `${first.code} ${first.title}`.toLowerCase().startsWith(query);
      const secondStartsWith = `${second.code} ${second.title}`.toLowerCase().startsWith(query);
      return Number(secondStartsWith) - Number(firstStartsWith) || `${first.code} ${first.title}`.localeCompare(`${second.code} ${second.title}`);
    });
  }, [search, sortedCourses]);

  async function openCourse(course: Course) {
    setSearchOpen(false);
    setBusy(true);
    try {
      if (section === "summaries") {
        const data = await adminRequest(`/api/admin/modules?courseId=${course.id}`);
        setModules(data.modules);
      }
      if (section === "questions") {
        const data = await adminRequest(`/api/admin/questions?courseId=${course.id}`);
        setBanks(data.banks);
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

  function backToCourses() {
    setSelectedCourse(null);
    setSelectedModule(null);
    setSearch("");
  }

  async function deleteCourse(course: Course) {
    if (!window.confirm(`Delete ${course.code} ${course.title} and all of its content?`)) return;
    await runMutation(async () => {
      await adminRequest(`/api/admin/courses?id=${course.id}`, { method: "DELETE" });
      setCourses((current) => current.filter((item) => item.id !== course.id));
      await refreshAfterSave("Course and its content deleted.", refreshCourses);
    }, "Could not delete course.");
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

  async function importQuestions(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCourse) return;
    await runMutation(async () => {
      const singleCsv = stringifyQuestionCsv([
        QUESTION_CSV_HEADERS,
        [singleQuestion.question, singleQuestion.questionType, singleQuestion.questionType === "FBQ" ? "" : singleQuestion.optionA, singleQuestion.questionType === "FBQ" ? "" : singleQuestion.optionB, singleQuestion.questionType === "MCQ" ? singleQuestion.optionC : "", singleQuestion.questionType === "MCQ" ? singleQuestion.optionD : "", singleQuestion.correctAnswer, singleQuestion.explanation],
      ]);
      let data;
      try {
        data = await adminRequest("/api/admin/import", { method: "POST", body: JSON.stringify({ courseId: selectedCourse.id, year: questionYear, csv: questionMode === "single" ? singleCsv : csv }) });
      } catch (error) {
        setQuestionImportErrors([error instanceof Error ? error.message : "Question import failed."]);
        throw error;
      }
      setQuestionImportErrors([]);
      setBanks((current) => {
        const year = Number(questionYear);
        const existing = current.find((bank) => bank.year === year);
        return existing
          ? current.map((bank) => bank.id === existing.id ? { ...bank, questionCount: bank.questionCount + data.imported } : bank)
          : [...current, { id: data.bankId, year, questionCount: data.imported }].sort((a, b) => a.year - b.year);
      });
      setCsv("");
      setSingleQuestion({ question: "", questionType: "MCQ", optionA: "", optionB: "", optionC: "", optionD: "", correctAnswer: "A", explanation: "" });
      setShowQuestionImport(false);
      await refreshAfterSave(`${data.imported} questions imported${data.invalid ? `; ${data.invalid} invalid rows skipped` : ""}.`, async () => {
        const bankData = await adminRequest(`/api/admin/questions?courseId=${selectedCourse.id}`);
        setBanks(bankData.banks);
        await refreshCourses();
      });
    }, "Question import failed.");
  }

  async function convertPdf(file: File | undefined) {
    if (!file || convertingPdf) return;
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
      notify(`PDF converted${data.chunks ? ` in ${data.chunks} chunks` : ""}. Review the CSV before importing.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "PDF conversion failed.");
    } finally {
      setConvertingPdf(false);
    }
  }

  async function deleteBank() {
    if (!selectedBankToDelete || saving) return;
    const bank = selectedBankToDelete;
    setSaving(true);
    try {
      await adminRequest(`/api/admin/questions?id=${bank.id}`, { method: "DELETE" });
      setBanks((current) => current.filter((item) => item.id !== bank.id));
      await refreshAfterSave("Question bank deleted.", refreshCourses);
      setSelectedBankToDelete(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete question bank.");
    } finally {
      setSaving(false);
    }
  }

  const heading = section === "courses" ? "Course library" : section === "summaries" ? "Course summaries" : "Questions";

  return <section className="admin-content-manager" aria-busy={saving}>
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
        <div><h2>{heading}</h2><p>{section === "courses" ? "Browse course content and manage the study catalogue." : "Choose a course to organise its modules and study units."}</p></div>
        {section === "courses" && <button onClick={() => setShowCourseForm((value) => !value)}>{showCourseForm ? "Cancel" : "+ Add Course"}</button>}
      </div>
      <div className="admin-course-picker">
        <label htmlFor="course-search">Search courses</label>
        <input id="course-search" role="combobox" aria-autocomplete="list" aria-controls="admin-course-suggestions" aria-expanded={searchOpen} value={search} onFocus={() => setSearchOpen(true)} onChange={(event) => { setSearch(event.target.value); setSearchOpen(true); }} onKeyDown={(event) => { if (event.key === "Escape") setSearchOpen(false); if (event.key === "Enter" && matchingCourses[0]) { event.preventDefault(); if (section !== "courses") void openCourse(matchingCourses[0]); else setSearchOpen(false); } }} placeholder="Search by course code or name" autoComplete="off" />
        {searchOpen && <div id="admin-course-suggestions" className="admin-course-suggestions" role="listbox">{matchingCourses.slice(0, 8).map((course) => <button type="button" role="option" aria-selected={false} key={course.id} onMouseDown={(event) => event.preventDefault()} onClick={() => section === "courses" ? setSearchOpen(false) : void openCourse(course)}><strong>{course.code}</strong><span>{course.title}</span></button>)}{!matchingCourses.length && <span className="admin-empty">No results found</span>}</div>}
      </div>
      {showCourseForm && <form className="admin-create-form" onSubmit={createCourse}><div><label>Course code<input required maxLength={20} value={courseForm.code} onChange={(event) => setCourseForm({ ...courseForm, code: event.target.value })} placeholder="ECO231" /></label><label>Course title<input required maxLength={160} value={courseForm.title} onChange={(event) => setCourseForm({ ...courseForm, title: event.target.value })} placeholder="Introduction to Economics" /></label><label>Description<input value={courseForm.description} onChange={(event) => setCourseForm({ ...courseForm, description: event.target.value })} placeholder="Short course description" /></label></div><button type="submit">Save course</button></form>}
      <div className="admin-course-list">{matchingCourses.map((course) => <article className="admin-course-row" key={course.id}>
        {section !== "courses" ? <button className="admin-course-row-main" onClick={() => void openCourse(course)}><strong>{course.code} {course.title}</strong><small>{section === "summaries" ? `${course.moduleCount} modules · ${course.unitCount} units` : `${course.questionCount} questions`}</small></button> : <div className="admin-course-row-main"><strong>{course.code} {course.title}</strong><small>{course.moduleCount} modules · {course.unitCount} units · {course.questionCount} questions</small></div>}
        {section === "courses" && <button className="admin-icon-button admin-delete-button" aria-label={`Delete ${course.code} ${course.title}`} title="Delete course" onClick={() => void deleteCourse(course)}><TrashIcon/></button>}
      </article>)}{!matchingCourses.length && <div className="admin-empty">No courses found.</div>}</div>
    </> : <>
      <button className="admin-text-back" onClick={selectedModule ? () => setSelectedModule(null) : backToCourses}>← {selectedModule ? selectedCourse.code : "All courses"}</button>
      <div className="admin-section-intro admin-manager-heading"><div><h2>{selectedCourse.code} {selectedCourse.title}{selectedModule ? ` / ${selectedModule.title}` : ""}</h2><p>{selectedModule ? `${units.length} units` : section === "summaries" ? `${modules.length} modules · ${selectedCourse.unitCount} units` : `${selectedCourse.questionCount} questions`}</p></div>
        {section === "summaries" && !selectedModule && <button onClick={() => setDialog({ mode: "add" })}>+ Add Module</button>}
        {section === "summaries" && selectedModule && <button onClick={() => { setUnitForm({ title: "", content: "" }); setDialog({ mode: "add" }); }}>+ Add Unit</button>}
        {section === "questions" && <button onClick={() => setShowQuestionImport((value) => !value)}>+ Add Questions</button>}
      </div>
      {busy && <div className="admin-empty">Loading…</div>}
      {section === "summaries" && !selectedModule && <div className="admin-course-list">{modules.map((module, index) => <article className="admin-course-row" key={module.id}><button className="admin-course-row-main" onClick={() => void openModule(module)}><strong>{index + 1}. {module.title}</strong><small>{module.unitCount} units</small></button><button className="admin-icon-button admin-delete-button" aria-label={`Delete module ${module.title}`} title="Delete module" onClick={() => setSelectedModuleToDelete(module)}><TrashIcon/></button></article>)}{!modules.length && <div className="admin-empty">No modules added yet.</div>}</div>}
      {section === "summaries" && selectedModule && <div className="admin-course-list">{units.map((unit, index) => <article className="admin-course-row" key={unit.id}><button className="admin-course-row-main" onClick={() => setDialog({ mode: "view", unit })}><strong>{index + 1}. {unit.title}</strong></button><div className="admin-row-actions"><button className="admin-icon-button" aria-label={`Edit ${unit.title}`} title="Edit unit" onClick={() => { setUnitForm({ title: unit.title, content: unit.content }); setDialog({ mode: "edit", unit }); }}>✎</button><button className="admin-icon-button admin-delete-button" aria-label={`Delete ${unit.title}`} title="Delete unit" onClick={() => void deleteUnit(unit)}><TrashIcon/></button></div></article>)}{!units.length && <div className="admin-empty">No units added yet.</div>}</div>}
      {section === "questions" && <>
        {showQuestionImport && <form className="admin-question-import" onSubmit={importQuestions}>
          <div className="admin-question-mode"><button type="button" aria-pressed={questionMode === "single"} onClick={() => setQuestionMode("single")}>One question</button><button type="button" aria-pressed={questionMode === "bulk"} onClick={() => setQuestionMode("bulk")}>Bulk CSV</button></div>
          <label>Question year<input required type="number" min="1900" max="2200" value={questionYear} onChange={(event) => setQuestionYear(event.target.value)} /></label>
          {questionMode === "bulk" ? <>
            <label>CSV file<input type="file" accept=".csv,text/csv" onChange={async (event) => { const file = event.target.files?.[0]; if (file) setCsv(await file.text()); }} /></label>
            <label>Convert question-bank PDF<input type="file" accept=".pdf,application/pdf" disabled={convertingPdf} onChange={(event) => { void convertPdf(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
            {convertingPdf && <div className="admin-saving-status" role="status">Converting PDF to CSV…</div>}
            <label className="admin-question-csv">CSV content<textarea required rows={7} value={csv} onChange={(event) => setCsv(event.target.value)} placeholder="question,questionType,optionA,optionB,optionC,optionD,correctAnswer,explanation" /></label>
            <div className="admin-prompt-helper"><strong>PDF to CSV prompt helper</strong><textarea readOnly rows={7} value={csvPrompt} /><button type="button" onClick={() => { void navigator.clipboard.writeText(csvPrompt).then(() => notify("Prompt copied.")); }}>Copy prompt</button></div>
          </> : <>
            <div className="admin-question-mode"><button type="button" aria-pressed={singleQuestion.questionType === "MCQ"} onClick={() => setSingleQuestion({ ...singleQuestion, questionType: "MCQ", correctAnswer: ["A", "B", "C", "D"].includes(singleQuestion.correctAnswer) ? singleQuestion.correctAnswer : "A" })}>MCQ</button><button type="button" aria-pressed={singleQuestion.questionType === "FBQ"} onClick={() => setSingleQuestion({ ...singleQuestion, questionType: "FBQ", correctAnswer: "" })}>FBQ</button><button type="button" aria-pressed={singleQuestion.questionType === "TF"} onClick={() => setSingleQuestion({ ...singleQuestion, questionType: "TF", optionA: "True", optionB: "False", optionC: "", optionD: "", correctAnswer: ["A", "B"].includes(singleQuestion.correctAnswer) ? singleQuestion.correctAnswer : "A" })}>True / False</button></div>
            <label className="admin-single-question">Question<textarea required rows={3} value={singleQuestion.question} onChange={(event) => setSingleQuestion({ ...singleQuestion, question: event.target.value })} /></label>
            {singleQuestion.questionType === "MCQ" ? <>{(["A", "B", "C", "D"] as const).map((letter) => <label key={letter}>Option {letter}<input required value={singleQuestion[`option${letter}`]} onChange={(event) => setSingleQuestion({ ...singleQuestion, [`option${letter}`]: event.target.value })} /></label>)}<label>Correct option<select required value={singleQuestion.correctAnswer} onChange={(event) => setSingleQuestion({ ...singleQuestion, correctAnswer: event.target.value })}><option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option></select></label></> : singleQuestion.questionType === "TF" ? <label>Correct answer<select required value={singleQuestion.correctAnswer} onChange={(event) => setSingleQuestion({ ...singleQuestion, correctAnswer: event.target.value })}><option value="A">True</option><option value="B">False</option></select></label> : <label>Correct answer<input required value={singleQuestion.correctAnswer} onChange={(event) => setSingleQuestion({ ...singleQuestion, correctAnswer: event.target.value })} placeholder="Exact missing word or phrase" /></label>}
            <label>Explanation<input value={singleQuestion.explanation} onChange={(event) => setSingleQuestion({ ...singleQuestion, explanation: event.target.value })} /></label>
          </>}
          {questionImportErrors.length > 0 && <div className="admin-import-errors" role="alert"><strong>Import needs attention:</strong><ul>{questionImportErrors.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></div>}
          <button type="submit" disabled={saving || convertingPdf}>{saving ? "Importing…" : convertingPdf ? "Converting PDF…" : `Import question${questionMode === "single" ? "" : "s"}`}</button>
        </form>}
        <div className="admin-course-list">{banks.map((bank, index) => <article className="admin-course-row" key={bank.id}><div className="admin-course-row-main"><strong>{index + 1}. {bank.year}</strong><small>{bank.questionCount} questions</small></div><button className="admin-icon-button admin-delete-button" aria-label={`Delete ${bank.year} question bank`} title="Delete question bank" onClick={() => setSelectedBankToDelete(bank)}><TrashIcon/></button></article>)}{!banks.length && <div className="admin-empty">No question banks added yet.</div>}</div>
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
        <h2 id="delete-bank-title">Delete {selectedBankToDelete.year} question bank and all its questions?</h2>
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
      <span className="admin-question-eyebrow">ADMIN / QUESTIONS</span>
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
