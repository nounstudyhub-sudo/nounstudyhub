"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, FileUp, LoaderCircle, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";
import "./admin-content.css";

type Course = { id: string; code: string; title: string; description?: string };
type Question = {
  id: string;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation?: string | null;
};
type ModuleItem = { id: string; title: string; position: number; unitCount: number };
type UnitItem = { id: string; title: string };
type Tab = "questions" | "modules" | "details";
type QuestionForm = {
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string;
};
type ImportPreview = { validRows: number; invalidRows: string[]; duplicates: number; detectedRows: number };
type UnitForm = { moduleId: string; title: string; content: string };
type ModuleDialog = { mode: "add" } | { mode: "rename"; module: ModuleItem };

const emptyQuestion: QuestionForm = {
  question: "",
  optionA: "",
  optionB: "",
  optionC: "",
  optionD: "",
  correctAnswer: "A",
  explanation: "",
};

function activeTab(value: string | null): Tab {
  return value === "modules" || value === "details" ? value : "questions";
}

async function parseJsonResponse(response: Response, action: string) {
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(`Could not ${action} (status ${response.status}). Please try again.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error(`Could not ${action} (status ${response.status}). Please try again.`);
  }
}

async function requestJson(url: string, options?: RequestInit, action = "complete the request") {
  const response = await fetch(url, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) },
  });
  redirectOnAdminUnauthorized(response);
  const payload = await parseJsonResponse(response, action);
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : `Could not ${action}.`;
    throw new Error(`${message} (status ${response.status}). Please try again.`);
  }
  return payload;
}

export default function AdminCourseWorkspace({ courseId, initialCourse }: { courseId: string; initialCourse: Course }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [course, setCourse] = useState(initialCourse);
  const [courseCounts, setCourseCounts] = useState({ modules: 0, units: 0, questions: 0 });
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [units, setUnits] = useState<Record<string, UnitItem[]>>({});
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionTotal, setQuestionTotal] = useState(0);
  const [questionPage, setQuestionPage] = useState(1);
  const [query, setQuery] = useState("");
  const [loadingCourse, setLoadingCourse] = useState(true);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [loadingModules, setLoadingModules] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [questionForm, setQuestionForm] = useState<QuestionForm>(emptyQuestion);
  const [editingQuestion, setEditingQuestion] = useState<string | null>(null);
  const [questionEditorOpen, setQuestionEditorOpen] = useState(false);
  const [importCsv, setImportCsv] = useState("");
  const [importName, setImportName] = useState("");
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importMessage, setImportMessage] = useState("");
  const [courseForm, setCourseForm] = useState({ code: initialCourse.code, title: initialCourse.title });
  const [moduleDialog, setModuleDialog] = useState<ModuleDialog | null>(null);
  const [moduleName, setModuleName] = useState("");
  const [dialogNameError, setDialogNameError] = useState("");
  const [unitForm, setUnitForm] = useState<UnitForm | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const deleteInputRef = useRef<HTMLInputElement>(null);
  const tab = activeTab(searchParams.get("tab"));

  useEffect(() => {
    const urlTab = searchParams.get("tab");
    if (!urlTab) {
      router.replace(`${pathname}?tab=questions`, { scroll: false });
    }
  }, [pathname, router, searchParams]);

  const setTabInUrl = (nextTab: Tab) => {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("tab", nextTab);
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  };

  const loadCourse = useCallback(async () => {
    setLoadingCourse(true);
    try {
      const data = await requestJson(`/api/admin/courses/${courseId}`);
      setCourse(data.course);
      setCourseCounts(data.counts);
      setCourseForm({ code: data.course.code, title: data.course.title });
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load course.");
    } finally {
      setLoadingCourse(false);
    }
  }, [courseId]);

  const loadQuestions = useCallback(async (page = 1, append = false, search = query) => {
    setLoadingQuestions(true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (search.trim()) params.set("q", search.trim());
      const data = await requestJson(`/api/admin/courses/${courseId}/questions?${params}`, undefined, "load course questions");
      setQuestions((current) => append ? [...current, ...data.questions] : data.questions);
      setQuestionTotal(data.total);
      if (page === 1 && !search.trim()) setCourseCounts((current) => ({ ...current, questions: data.total }));
      setQuestionPage(page);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load questions.");
    } finally {
      setLoadingQuestions(false);
    }
  }, [courseId, query]);

  const loadModules = useCallback(async () => {
    setLoadingModules(true);
    try {
      const data = await requestJson(`/api/admin/modules?courseId=${encodeURIComponent(courseId)}`);
      const rows = data.modules as ModuleItem[];
      setModules(rows);
      const unitEntries = await Promise.all(rows.map(async (module) => {
        const unitData = await requestJson(`/api/admin/summaries?moduleId=${module.id}`);
        return [module.id, unitData.summaries as UnitItem[]] as const;
      }));
      setUnits(Object.fromEntries(unitEntries));
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load modules.");
    } finally {
      setLoadingModules(false);
    }
  }, [courseId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadCourse(), 0);
    return () => window.clearTimeout(timer);
  }, [loadCourse]);

  useEffect(() => {
    if (tab === "questions") {
      const timer = window.setTimeout(() => void loadQuestions(1, false, query), 200);
      return () => window.clearTimeout(timer);
    }
    if (tab === "modules") {
      const timer = window.setTimeout(() => void loadModules(), 0);
      return () => window.clearTimeout(timer);
    }
  }, [loadModules, loadQuestions, query, tab]);

  useEffect(() => {
    if (!deleteOpen) return;
    deleteInputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setDeleteOpen(false);
      if (event.key === "Tab") {
        const focusable = Array.from(document.querySelectorAll<HTMLElement>("[data-course-delete-dialog] button:not(:disabled), [data-course-delete-dialog] input:not(:disabled)"));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [busy, deleteOpen]);

  const questionCount = courseCounts.questions;
  const computedUnitCount = useMemo(() => modules.reduce((count, module) => count + (module.unitCount ?? units[module.id]?.length ?? 0), 0), [modules, units]);
  const unitCount = modules.length ? computedUnitCount : courseCounts.units;
  const moduleCount = modules.length || courseCounts.modules;
  const matchingQuestionCount = questionTotal;
  const normalizedConfirmation = deleteConfirmation.trim().toLocaleUpperCase();
  const canDeleteCourse = normalizedConfirmation === course.code.toLocaleUpperCase();
  const unitModule = unitForm ? modules.find((module) => module.id === unitForm.moduleId) ?? null : null;

  async function saveQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const options = [questionForm.optionA, questionForm.optionB, questionForm.optionC, questionForm.optionD].map((item) => item.trim());
    if (options.some((item) => !item)) {
      setError("All four options are required.");
      return;
    }
    if (new Set(options.map((item) => item.toLocaleLowerCase())).size !== options.length) {
      setError("All four options must be distinct.");
      return;
    }
    setBusy(true);
    try {
      const data = await requestJson(`/api/admin/courses/${courseId}/questions`, {
        method: editingQuestion ? "PATCH" : "POST",
        body: JSON.stringify({ ...questionForm, ...(editingQuestion ? { questionId: editingQuestion } : {}) }),
      }, "save question");
      setQuestions((current) => editingQuestion
        ? current.map((item) => item.id === data.question.id ? data.question : item)
        : [data.question, ...current]);
      if (!editingQuestion) {
        setQuestionTotal((current) => current + 1);
        setCourseCounts((current) => ({ ...current, questions: current.questions + 1 }));
      }
      setQuestionForm(emptyQuestion);
      setEditingQuestion(null);
      setQuestionEditorOpen(false);
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save question.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteQuestion(question: Question) {
    if (!window.confirm("Delete this question?")) return;
    setBusy(true);
    try {
      await requestJson(`/api/admin/courses/${courseId}/questions?questionId=${encodeURIComponent(question.id)}`, { method: "DELETE" });
      setQuestions((current) => current.filter((item) => item.id !== question.id));
      setQuestionTotal((current) => Math.max(0, current - 1));
      setCourseCounts((current) => ({ ...current, questions: Math.max(0, current.questions - 1) }));
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete question.");
    } finally {
      setBusy(false);
    }
  }

  async function previewCsv(file: File | undefined) {
    setImportPreview(null);
    setImportMessage("");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Choose a .csv file.");
      return;
    }
    try {
      const csv = await file.text();
      const data = await requestJson(`/api/admin/courses/${courseId}/questions/import`, { method: "POST", body: JSON.stringify({ csv }) });
      setImportCsv(csv);
      setImportName(file.name);
      setImportPreview(data);
      setError("");
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Could not preview CSV.");
    }
  }

  async function confirmImport() {
    if (!importCsv || !importPreview?.validRows) return;
    setBusy(true);
    try {
      const data = await requestJson(`/api/admin/courses/${courseId}/questions/import`, {
        method: "POST",
        body: JSON.stringify({ csv: importCsv, confirm: true }),
      });
      setImportMessage(`${data.imported} questions imported · ${data.duplicates} duplicates skipped · ${data.invalid} invalid rows skipped.`);
      setCourseCounts((current) => ({ ...current, questions: current.questions + data.imported }));
      setImportPreview(null);
      setImportCsv("");
      setImportName("");
      await loadQuestions(1, false, query);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Could not import questions.");
    } finally {
      setBusy(false);
    }
  }

  async function saveCourseDetails(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const data = await requestJson(`/api/admin/courses/${courseId}`, {
        method: "PATCH",
        body: JSON.stringify(courseForm),
      });
      setCourse(data.course);
      setCourseForm({ code: data.course.code, title: data.course.title });
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not update course.");
    } finally {
      setBusy(false);
    }
  }

  function openAddModule() {
    setModuleName("");
    setDialogNameError("");
    setModuleDialog({ mode: "add" });
  }

  function openRenameModule(module: ModuleItem) {
    setModuleName(module.title);
    setDialogNameError("");
    setModuleDialog({ mode: "rename", module });
  }

  function closeModuleDialog() {
    if (busy) return;
    setModuleDialog(null);
    setDialogNameError("");
    setUnitForm(null);
  }

  async function saveModuleName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!moduleDialog) return;
    const title = moduleName.trim();
    if (!title) {
      setDialogNameError("Enter a module name.");
      return;
    }
    if (moduleDialog.mode === "rename" && title === moduleDialog.module.title) {
      setModuleDialog(null);
      return;
    }
    setBusy(true);
    try {
      if (moduleDialog.mode === "add") {
        await requestJson("/api/admin/modules", { method: "POST", body: JSON.stringify({ courseId, title }) });
        await loadModules();
        await loadCourse();
      } else {
        await requestJson(`/api/admin/modules/${moduleDialog.module.id}`, { method: "PUT", body: JSON.stringify({ title }) });
        await loadModules();
      }
      setModuleDialog(null);
      setDialogNameError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : `Could not ${moduleDialog.mode === "add" ? "add" : "rename"} module.`);
    } finally {
      setBusy(false);
    }
  }

  function openAddUnit(module: ModuleItem) {
    setDialogNameError("");
    setUnitForm({ moduleId: module.id, title: "", content: "" });
  }

  async function deleteModule(module: ModuleItem) {
    if (!window.confirm(`Delete “${module.title}” and its ${module.unitCount} units?`)) return;
    setBusy(true);
    try {
      await requestJson(`/api/admin/modules?id=${module.id}`, { method: "DELETE" });
      await loadModules();
      await loadCourse();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete module.");
    } finally {
      setBusy(false);
    }
  }

  async function saveUnit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!unitForm) return;
    if (!unitForm.title.trim()) {
      setDialogNameError("Enter a unit name.");
      return;
    }
    setBusy(true);
    try {
      await requestJson("/api/admin/summaries", {
        method: "POST",
        body: JSON.stringify(unitForm),
      });
      setUnitForm(null);
      setDialogNameError("");
      await loadModules();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not add unit.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteCourse() {
    if (!canDeleteCourse || busy) return;
    setBusy(true);
    setDeleteError("");
    try {
      await requestJson(`/api/admin/courses?id=${encodeURIComponent(courseId)}`, { method: "DELETE" });
      window.sessionStorage.setItem("adminCourseToast", "Course deleted");
      router.push("/admin/courses");
    } catch (deleteError) {
      setDeleteError(deleteError instanceof Error ? deleteError.message : "Could not delete course.");
      setBusy(false);
    }
  }

  return <section className="admin-course-workspace" aria-busy={busy || loadingCourse}>
    {error && <div className="admin-course-workspace-error" role="alert"><AlertCircle size={18} aria-hidden="true"/><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError("")}><X size={17}/></button></div>}
    {loadingCourse ? <div className="admin-course-workspace-skeleton" role="status" aria-label="Loading course"><span/><span/><span/></div> : <>
      <header className="admin-course-detail-heading">
        <div><span>{course.code}</span><h2>{course.title}</h2></div>
      </header>
      <div className="admin-course-detail-stats" aria-label="Course statistics">
        {[["MODULES", moduleCount], ["UNITS", unitCount], ["QUESTIONS", questionCount]].map(([label, count]) => <div key={label}><span>{label}</span><strong>{count}</strong></div>)}
      </div>
      <button type="button" className="admin-course-delete-open" onClick={() => { setDeleteError(""); setDeleteConfirmation(""); setDeleteOpen(true); }}><Trash2 size={17} aria-hidden="true"/>Delete course</button>
      <div className="admin-course-tabs" role="tablist" aria-label="Course management sections">
        {(["questions", "modules", "details"] as const).map((value) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTabInUrl(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}
      </div>

      {tab === "questions" && <section className="admin-course-tab-panel" role="tabpanel">
        <div className="admin-course-question-actions">
          <button type="button" onClick={() => { setEditingQuestion(null); setQuestionForm(emptyQuestion); setQuestionEditorOpen(true); }}><Plus size={17}/>Add question</button>
          <label className="admin-course-import-trigger"><Upload size={17}/>Import CSV<input type="file" accept=".csv,text/csv" aria-label="Import questions from CSV" onChange={(event) => void previewCsv(event.target.files?.[0])}/></label>
        </div>
        <label className="admin-course-question-search"><Search size={18} aria-hidden="true"/><input aria-label="Search questions" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search questions"/></label>
        {importName && <p className="admin-course-import-filename"><FileUp size={15}/>{importName}</p>}
        {importPreview && <div className="admin-course-import-preview">
          <strong>{importPreview.validRows} valid rows ready to import</strong>
          <p>{importPreview.duplicates} exact duplicates will be skipped.</p>
          {importPreview.invalidRows.length > 0 && <div><b>Invalid rows:</b><ul>{importPreview.invalidRows.map((item) => <li key={item}>{item}</li>)}</ul></div>}
          <div className="admin-course-import-preview-actions"><button type="button" onClick={() => { setImportPreview(null); setImportCsv(""); setImportName(""); }}>Cancel</button><button type="button" disabled={!importPreview.validRows || busy} onClick={() => void confirmImport()}>{busy ? "Importing…" : "Import valid rows"}</button></div>
        </div>}
        {importMessage && <p className="admin-course-import-success" role="status">{importMessage}</p>}
        {questionEditorOpen && <form className="admin-course-question-form" onSubmit={(event) => void saveQuestion(event)}>
          <h3>{editingQuestion ? "Edit question" : "Add question"}</h3>
          <label>Question<textarea required rows={3} maxLength={2000} value={questionForm.question} onChange={(event) => setQuestionForm({ ...questionForm, question: event.target.value })}/></label>
          {(["optionA", "optionB", "optionC", "optionD"] as const).map((key, index) => <label key={key}>Option {String.fromCharCode(65 + index)}<input required maxLength={500} value={questionForm[key]} onChange={(event) => setQuestionForm({ ...questionForm, [key]: event.target.value })}/></label>)}
          <label>Correct answer<select value={questionForm.correctAnswer} onChange={(event) => setQuestionForm({ ...questionForm, correctAnswer: event.target.value })}>{["A", "B", "C", "D"].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <label>Explanation<textarea rows={3} maxLength={5000} value={questionForm.explanation} onChange={(event) => setQuestionForm({ ...questionForm, explanation: event.target.value })}/></label>
          <div><button type="button" disabled={busy} onClick={() => { setQuestionEditorOpen(false); setEditingQuestion(null); setQuestionForm(emptyQuestion); }}>Cancel</button><button type="submit" disabled={busy}>{busy ? "Saving…" : "Save question"}</button></div>
        </form>}
        {loadingQuestions && !questions.length ? <div className="admin-course-question-skeletons" role="status" aria-label="Loading questions">{[0, 1, 2].map((item) => <span key={item}/>)}</div>
          : <div className="admin-course-question-list">{questions.map((question, index) => <article key={question.id}>
            <header><span>QUESTION {(questionPage - 1) * 20 + index + 1}</span><b>Answer: {question.correctAnswer}</b></header>
            <p>{question.question}</p>
            <div className="admin-course-question-card-actions"><button type="button" onClick={() => { setEditingQuestion(question.id); setQuestionForm({ question: question.question, optionA: question.optionA ?? "", optionB: question.optionB ?? "", optionC: question.optionC ?? "", optionD: question.optionD ?? "", correctAnswer: question.correctAnswer, explanation: question.explanation ?? "" }); setQuestionEditorOpen(true); }}>Edit</button><button type="button" onClick={() => void deleteQuestion(question)}>Delete</button></div>
          </article>)}</div>}
        {!loadingQuestions && !questions.length && <p className="admin-course-workspace-empty">{query ? "No questions match your search." : "No questions yet."}</p>}
        <p className="admin-course-pagination-count">Showing {questions.length} of {matchingQuestionCount}</p>
        {questions.length < matchingQuestionCount && <button className="admin-course-load-more" type="button" disabled={loadingQuestions} onClick={() => void loadQuestions(questionPage + 1, true, query)}>{loadingQuestions ? "Loading…" : "Load more"}</button>}
      </section>}

      {tab === "modules" && <section className="admin-course-tab-panel" role="tabpanel">
        <div className="admin-course-module-panel-header"><h3>Modules and units</h3><button type="button" disabled={busy} onClick={openAddModule}><Plus size={17}/>Add module</button></div>
        {loadingModules ? <div className="admin-course-question-skeletons" role="status" aria-label="Loading modules"><span/><span/></div>
          : modules.length ? <div className="admin-course-module-list">{modules.map((module, index) => <article key={module.id}>
            <header><b>{index + 1}. {module.title}</b><span>{units[module.id]?.length ?? module.unitCount} units</span></header>
            <div className="admin-course-module-actions"><button type="button" disabled={busy} onClick={() => openRenameModule(module)}><Pencil size={15}/>Rename</button><button type="button" disabled={busy} onClick={() => openAddUnit(module)}><Plus size={15}/>Add unit</button><button type="button" disabled={busy} onClick={() => void deleteModule(module)}><Trash2 size={15}/>Delete</button></div>
            {(units[module.id] ?? []).length > 0 && <ul>{units[module.id].map((unit) => <li key={unit.id}>{unit.title}</li>)}</ul>}
          </article>)}</div>
          : <p className="admin-course-workspace-empty">No modules yet.</p>}
      </section>}

      {tab === "details" && <section className="admin-course-tab-panel" role="tabpanel">
        <form className="admin-course-details-form" onSubmit={(event) => void saveCourseDetails(event)}>
          <h3>Course details</h3>
          <label>Course code<input required maxLength={20} value={courseForm.code} onChange={(event) => setCourseForm({ ...courseForm, code: event.target.value })}/></label>
          <label>Course title<input required maxLength={160} value={courseForm.title} onChange={(event) => setCourseForm({ ...courseForm, title: event.target.value })}/></label>
          <button type="submit" disabled={busy}>{busy ? <><LoaderCircle size={17} className="admin-course-spin"/>Saving…</> : "Save changes"}</button>
        </form>
      </section>}
    </>}

    {(moduleDialog || unitForm) && <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) closeModuleDialog(); }}
      onKeyDown={(event) => { if (event.key === "Escape" && !busy) { event.preventDefault(); closeModuleDialog(); } }}
    >
      <section className="w-full max-w-[440px] rounded-[18px] border border-[#dfe9e2] bg-white p-5 shadow-lg" role="dialog" aria-modal="true" aria-labelledby="admin-module-dialog-title">
        <header className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="admin-module-dialog-title" className="m-0 font-serif text-[20px] font-bold text-[#132019]">
              {moduleDialog?.mode === "add" ? "Add module" : moduleDialog?.mode === "rename" ? "Rename module" : "Add unit"}
            </h2>
            {unitForm && unitModule && <p className="mt-1 mb-0 text-[13px] text-[#5b6b62]">{unitModule.title}</p>}
          </div>
          <button type="button" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[24px] leading-none text-[#5b6b62] hover:bg-[#f0f4f1] focus-visible:outline-2 focus-visible:outline-[#0f8d5d]" aria-label="Close dialog" disabled={busy} onClick={closeModuleDialog}>×</button>
        </header>
        <form onSubmit={(event) => moduleDialog ? void saveModuleName(event) : void saveUnit(event)}>
          {moduleDialog ? <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[#44544a]">
            <span>Module name</span>
            <input
              autoFocus
              maxLength={160}
              value={moduleName}
              onChange={(event) => { setModuleName(event.target.value); setDialogNameError(""); }}
              placeholder="e.g. Introduction to Business"
              aria-invalid={Boolean(dialogNameError)}
              aria-describedby={dialogNameError ? "admin-module-name-error" : undefined}
              className="w-full rounded-[12px] border border-[#dfe9e2] bg-white px-3.5 py-2.5 text-[15px] text-[#132019] outline-none focus:border-[#0f8d5d] focus:ring-2 focus:ring-[#0f8d5d]/15"
            />
            {dialogNameError && <span id="admin-module-name-error" className="text-[12px] text-[#b3363a]" role="alert">{dialogNameError}</span>}
          </label> : unitForm && <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[#44544a]">
              <span>Unit name</span>
              <input
                autoFocus
                maxLength={180}
                value={unitForm.title}
                onChange={(event) => { setUnitForm({ ...unitForm, title: event.target.value }); setDialogNameError(""); }}
                placeholder="e.g. Meaning and Scope"
                aria-invalid={Boolean(dialogNameError)}
                aria-describedby={dialogNameError ? "admin-unit-name-error" : undefined}
                className="w-full rounded-[12px] border border-[#dfe9e2] bg-white px-3.5 py-2.5 text-[15px] text-[#132019] outline-none focus:border-[#0f8d5d] focus:ring-2 focus:ring-[#0f8d5d]/15"
              />
              {dialogNameError && <span id="admin-unit-name-error" className="text-[12px] text-[#b3363a]" role="alert">{dialogNameError}</span>}
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[#44544a]">
              <span>Unit contents</span>
              <textarea required rows={4} value={unitForm.content} onChange={(event) => setUnitForm({ ...unitForm, content: event.target.value })} className="w-full resize-y rounded-[12px] border border-[#dfe9e2] bg-white px-3.5 py-2.5 text-[15px] text-[#132019] outline-none focus:border-[#0f8d5d] focus:ring-2 focus:ring-[#0f8d5d]/15"/>
            </label>
          </div>}
          <footer className="mt-6 flex justify-end gap-2.5">
            <button type="button" disabled={busy} onClick={closeModuleDialog} className="min-h-11 rounded-[12px] border border-[#dfe9e2] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#5b6b62] hover:bg-[#f7faf8] disabled:cursor-wait disabled:opacity-60">Cancel</button>
            <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] bg-[#0f8d5d] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[#0b6e48] disabled:cursor-wait disabled:opacity-60">
              {busy && <LoaderCircle size={16} className="admin-course-spin" aria-hidden="true"/>}
              {busy ? "Saving…" : moduleDialog?.mode === "add" ? "Save module" : moduleDialog?.mode === "rename" ? "Save changes" : "Save unit"}
            </button>
          </footer>
        </form>
      </section>
    </div>}

    {deleteOpen && <div className="admin-course-delete-backdrop" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) setDeleteOpen(false); }}>
      <section className="admin-course-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-course-delete-title" data-course-delete-dialog>
        <h2 id="admin-course-delete-title">Delete this course?</h2>
        <div className="admin-course-delete-summary"><strong>{course.code}</strong><span>{course.title}</span></div>
        <p>This permanently deletes the course from the database, including its {moduleCount} modules, {unitCount} units and {questionCount} questions. This cannot be undone.</p>
        <label htmlFor="admin-course-delete-confirm">Type {course.code} to confirm</label>
        <input ref={deleteInputRef} id="admin-course-delete-confirm" value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} autoComplete="off"/>
        {deleteError && <p className="admin-course-delete-error" role="alert">{deleteError}</p>}
        <div className="admin-course-delete-dialog-actions"><button type="button" disabled={busy} onClick={() => setDeleteOpen(false)}>Cancel</button><button type="button" disabled={!canDeleteCourse || busy} onClick={() => void deleteCourse()}>{busy ? "Deleting…" : "Delete course"}</button></div>
      </section>
    </div>}
  </section>;
}
