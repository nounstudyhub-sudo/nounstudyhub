"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, ChevronDown, ChevronRight, GripVertical, Pencil, Plus, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import "./admin-summary-manager.css";

type SummaryStatus = "ready_for_review" | "generating" | "published" | "no_summary" | "failed";
type CourseSummary = {
  id: string; code: string; title: string; moduleCount: number; unitCount: number;
  publishedUnitCount?: number; draftUnitCount?: number; needsReview?: number; coverage?: number;
  status: SummaryStatus; legacy?: boolean; hasMaterialPdf?: boolean;
  batch?: { status?: string; counts?: { modules: number; units: number; needsReview: number }; progress?: { processedUnits: number; totalUnits: number }; aiProvider?: string; completedAt?: string; updatedAt?: string; error?: string } | null;
};
type Unit = { id: string; title: string; content: string; blocks?: unknown[]; status?: "draft" | "published" | "rejected"; source?: "ai" | "manual"; coverage?: { headingsFound?: number; headingsTotal?: number; termsFound?: number; termsTotal?: number }; needsReview?: Array<{ id?: string; reason?: string; page?: number }> };
type Module = { id: string; title: string; position: number; status?: "draft" | "published" | "rejected"; source?: "ai" | "manual"; units: Unit[] };

async function summaryRequest(url: string, options?: RequestInit) {
  const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) }, credentials: "include" });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "The request could not be completed.");
  return data;
}

function formatCount(count: number, singular: string) {
  return `${new Intl.NumberFormat("en").format(count)} ${count === 1 ? singular : `${singular}s`}`;
}

function coveragePercent(unit: Unit) {
  const coverage = unit.coverage;
  if (!coverage) return null;
  const found = Number(coverage.headingsFound ?? 0) + Number(coverage.termsFound ?? 0);
  const total = Number(coverage.headingsTotal ?? 0) + Number(coverage.termsTotal ?? 0);
  return total ? Math.round((found / total) * 100) : null;
}

function statusChip(status: SummaryStatus) {
  if (status === "ready_for_review") return "Ready for review";
  if (status === "generating") return "Generating…";
  if (status === "failed") return "Failed";
  if (status === "published") return "Published";
  return "No summary";
}

export default function AdminSummaryManager({ notify }: { notify: (message: string) => void }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const courseParam = searchParams.get("course") ?? "";
  const needsReviewParam = searchParams.get("filter") === "needs-review";
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(needsReviewParam ? "needs-review" : "all");
  const [selectedId, setSelectedId] = useState(courseParam);
  const [batch, setBatch] = useState<CourseSummary["batch"]>(null);
  const [modules, setModules] = useState<Module[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [moduleFilter, setModuleFilter] = useState(needsReviewParam ? "needs-review" : "all");
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [approveOpen, setApproveOpen] = useState(false);
  const [notifyStudents, setNotifyStudents] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draftSaved, setDraftSaved] = useState("");
  const [tab, setTab] = useState<"edit" | "preview" | "source">("edit");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pastePreview, setPastePreview] = useState<unknown[] | null>(null);
  const [pasteMode, setPasteMode] = useState<"local" | "ai">("local");

  const loadCourses = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await summaryRequest("/api/admin/summaries");
      setCourses((data.courses as CourseSummary[]) ?? []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load summaries.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCourse = useCallback(async (id: string) => {
    setLoading(true);
    setError("");
    try {
      const data = await summaryRequest(`/api/admin/summaries?course=${encodeURIComponent(id)}`);
      setBatch(data.batch as CourseSummary["batch"]);
      setModules((data.modules as Module[]) ?? []);
      const first = ((data.modules as Module[]) ?? []).find((module) => module.units.length);
      setExpanded((current) => ({ ...current, ...(first ? { [first.id]: true } : {}) }));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load this course.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadCourses(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCourses]);
  useEffect(() => {
    if (!courses.some((course) => course.status === "generating")) return;
    const timer = window.setInterval(() => { void loadCourses(); }, 10000);
    return () => window.clearInterval(timer);
  }, [courses, loadCourses]);
  useEffect(() => {
    if (!selectedId) return;
    const timer = window.setTimeout(() => { void loadCourse(selectedId); }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedId, loadCourse]);

  const normalizedSearch = search.trim().toLowerCase().replace(/_/g, "");
  const filteredCourses = useMemo(() => {
    const matches = courses.filter((course) => {
      const text = `${course.code} ${course.title}`.toLowerCase().replace(/_/g, "");
      const searchMatch = !normalizedSearch || text.includes(normalizedSearch);
      const filterMatch = filter === "all"
        || (filter === "needs-review" && course.status === "ready_for_review")
        || (filter === "generating" && course.status === "generating")
        || (filter === "published" && course.status === "published")
        || (filter === "no-summary" && course.status === "no_summary")
        || (filter === "failed" && course.status === "failed");
      return searchMatch && filterMatch;
    });
    const rank: Record<SummaryStatus, number> = { ready_for_review: 0, generating: 1, published: 2, no_summary: 3, failed: 4 };
    return matches.sort((a, b) => rank[a.status] - rank[b.status] || a.code.localeCompare(b.code));
  }, [courses, filter, normalizedSearch]);

  const selectedCourse = courses.find((course) => course.id === selectedId) ?? null;
  const allUnits = modules.flatMap((module) => module.units);
  const needsReviewCount = allUnits.reduce((count, unit) => count + (unit.needsReview?.length ?? 0), 0);
  const coverageValues = allUnits.map(coveragePercent).filter((value): value is number => value !== null);
  const averageCoverage = coverageValues.length ? Math.round(coverageValues.reduce((sum, value) => sum + value, 0) / coverageValues.length) : 0;

  async function generate(courseId: string) {
    try {
      await summaryRequest("/api/admin/summaries/generate", { method: "POST", body: JSON.stringify({ courseId }) });
      setCourses((current) => current.map((course) => course.id === courseId ? { ...course, status: "generating" } : course));
      notify("Summary draft generation started.");
    } catch (generationError) {
      notify(generationError instanceof Error ? generationError.message : "Could not generate summary.");
    }
  }

  async function approveAll() {
    if (!selectedCourse) return;
    setSaving(true);
    try {
      const data = await summaryRequest("/api/admin/summaries/approve", { method: "POST", body: JSON.stringify({ courseId: selectedCourse.id, notify: notifyStudents }) });
      setApproveOpen(false);
      notify(`${selectedCourse.code} summary published. ${Number(data.notifiedStudents ?? 0)} students notified.`);
      await loadCourse(selectedCourse.id);
      await loadCourses();
    } catch (approvalError) {
      notify(approvalError instanceof Error ? approvalError.message : "Could not approve summary.");
    } finally {
      setSaving(false);
    }
  }

  async function addModule() {
    if (!selectedCourse) return;
    const title = window.prompt("Module name");
    if (!title?.trim()) return;
    try {
      await summaryRequest("/api/admin/modules", { method: "POST", body: JSON.stringify({ courseId: selectedCourse.id, title: title.trim() }) });
      await loadCourse(selectedCourse.id);
      notify("Module added.");
    } catch (moduleError) { notify(moduleError instanceof Error ? moduleError.message : "Could not add module."); }
  }

  async function renameModule(module: Module) {
    const title = window.prompt("Rename module", module.title);
    if (!title?.trim() || title.trim() === module.title) return;
    try {
      await summaryRequest(`/api/admin/modules/${module.id}`, { method: "PUT", body: JSON.stringify({ title: title.trim() }) });
      await loadCourse(selectedCourse?.id ?? "");
      notify("Module renamed.");
    } catch (renameError) { notify(renameError instanceof Error ? renameError.message : "Could not rename module."); }
  }

  async function addUnit(module: Module) {
    const title = window.prompt("Unit title");
    if (!title?.trim()) return;
    try {
      const data = await summaryRequest("/api/admin/summaries", { method: "POST", body: JSON.stringify({ moduleId: module.id, title: title.trim(), content: "" }) });
      await loadCourse(selectedCourse?.id ?? "");
      const unit = data.summary as Unit;
      setSelectedModuleId(module.id);
      setSelectedUnit(unit);
      notify("Unit draft added.");
    } catch (unitError) { notify(unitError instanceof Error ? unitError.message : "Could not add unit."); }
  }

  async function saveUnit() {
    if (!selectedUnit) return;
    if (!selectedUnit.title.trim()) { notify("Unit title is required."); return; }
    setSaving(true);
    try {
      await summaryRequest(`/api/admin/units/${selectedUnit.id}`, { method: "PUT", body: JSON.stringify({ title: selectedUnit.title, blocks: selectedUnit.blocks ?? [] }) });
      setDraftSaved("Draft saved");
      notify("Draft saved.");
    } catch (saveError) { notify(saveError instanceof Error ? saveError.message : "Could not save draft."); }
    finally { setSaving(false); }
  }

  useEffect(() => {
    if (!selectedUnit) return;
    const timer = window.setInterval(() => {
      void summaryRequest(`/api/admin/units/${selectedUnit.id}`, {
        method: "PUT",
        body: JSON.stringify({ title: selectedUnit.title, blocks: selectedUnit.blocks ?? [] }),
      }).then(() => setDraftSaved("Draft saved")).catch(() => setDraftSaved(""));
    }, 30000);
    return () => window.clearInterval(timer);
  }, [selectedUnit]);

  async function approveUnit() {
    if (!selectedUnit) return;
    const unresolved = selectedUnit.needsReview?.length ?? 0;
    if (unresolved && !window.confirm(`${unresolved} item${unresolved === 1 ? "" : "s"} still need attention. Approve anyway?`)) return;
    setSaving(true);
    try {
      await saveUnit();
      await summaryRequest(`/api/admin/units/${selectedUnit.id}/approve`, { method: "POST" });
      notify("Unit published.");
      await loadCourse(selectedCourse?.id ?? "");
    } catch (approveError) { notify(approveError instanceof Error ? approveError.message : "Could not approve unit."); }
    finally { setSaving(false); }
  }

  async function rejectUnit(unit: Unit) {
    if (!window.confirm(`Reject “${unit.title}”?`)) return;
    try {
      await summaryRequest(`/api/admin/units/${unit.id}/reject`, { method: "POST" });
      await loadCourse(selectedCourse?.id ?? "");
      notify("Unit rejected.");
    } catch (rejectError) { notify(rejectError instanceof Error ? rejectError.message : "Could not reject unit."); }
  }

  async function moveModule(module: Module, direction: -1 | 1) {
    const index = modules.findIndex((item) => item.id === module.id);
    const next = index + direction;
    if (next < 0 || next >= modules.length) return;
    try {
      await summaryRequest(`/api/admin/modules/${module.id}`, { method: "PUT", body: JSON.stringify({ position: next }) });
      await summaryRequest(`/api/admin/modules/${modules[next].id}`, { method: "PUT", body: JSON.stringify({ position: index }) });
      await loadCourse(selectedCourse?.id ?? "");
      notify("Module moved.");
    } catch (moveError) { notify(moveError instanceof Error ? moveError.message : "Could not move module."); }
  }

  async function deleteModule(module: Module) {
    const unitCount = module.units.length;
    if (!window.confirm(`Delete “${module.title}” and ${formatCount(unitCount, "unit")}?`)) return;
    if (module.status === "published") {
      const typed = window.prompt(`Type "${module.title}" to delete this published module.`);
      if (typed !== module.title) return;
    }
    try {
      await summaryRequest(`/api/admin/modules/${module.id}`, { method: "DELETE" });
      await loadCourse(selectedCourse?.id ?? "");
      notify("Module deleted.");
    } catch (deleteError) { notify(deleteError instanceof Error ? deleteError.message : "Could not delete module."); }
  }

  async function approveUnitRow(unit: Unit) {
    try {
      await summaryRequest(`/api/admin/units/${unit.id}/approve`, { method: "POST" });
      await loadCourse(selectedCourse?.id ?? "");
      notify("Unit published.");
    } catch (approveError) { notify(approveError instanceof Error ? approveError.message : "Could not approve unit."); }
  }

  async function moveUnit(module: Module, unit: Unit, direction: -1 | 1) {
    const index = module.units.findIndex((item) => item.id === unit.id);
    const next = index + direction;
    if (next < 0 || next >= module.units.length) return;
    try {
      await summaryRequest(`/api/admin/units/${unit.id}`, { method: "PUT", body: JSON.stringify({ title: unit.title, position: next }) });
      await summaryRequest(`/api/admin/units/${module.units[next].id}`, { method: "PUT", body: JSON.stringify({ title: module.units[next].title, position: index }) });
      await loadCourse(selectedCourse?.id ?? "");
      notify("Unit moved.");
    } catch (moveError) { notify(moveError instanceof Error ? moveError.message : "Could not move unit."); }
  }

  async function deleteUnit(unit: Unit) {
    if (!window.confirm(`Delete “${unit.title}”?`)) return;
    try {
      await summaryRequest(`/api/admin/units/${unit.id}`, { method: "DELETE" });
      await loadCourse(selectedCourse?.id ?? "");
      notify("Unit deleted.");
    } catch (deleteError) { notify(deleteError instanceof Error ? deleteError.message : "Could not delete unit."); }
  }

  async function resolveReview(item: { id?: string; reason?: string; page?: number }, action: "fixed" | "keep") {
    if (!selectedUnit) return;
    try {
      await summaryRequest(`/api/admin/units/${selectedUnit.id}/resolve-review`, { method: "POST", body: JSON.stringify({ itemId: item.id, action, note: action === "keep" ? "Kept as printed." : "Resolved." }) });
      setSelectedUnit((current) => current ? { ...current, needsReview: current.needsReview?.filter((row) => row !== item) } : current);
      notify(action === "fixed" ? "Review item fixed." : "Review item kept as is.");
    } catch (resolveError) { notify(resolveError instanceof Error ? resolveError.message : "Could not resolve review item."); }
  }

  async function applyPastePreview() {
    if (!selectedUnit || !pastePreview) return;
    try {
      await summaryRequest(`/api/admin/units/${selectedUnit.id}/convert`, { method: "POST", body: JSON.stringify({ mode: pasteMode, text: pasteText, apply: true }) });
      setSelectedUnit((current) => current ? { ...current, blocks: pastePreview } : current);
      setPasteOpen(false);
      setPastePreview(null);
      notify("Preview applied as a pending revision.");
    } catch (applyError) { notify(applyError instanceof Error ? applyError.message : "Could not apply revision."); }
  }

  async function convertPaste() {
    if (!selectedUnit) return;
    try {
      const data = await summaryRequest(`/api/admin/units/${selectedUnit.id}/convert`, { method: "POST", body: JSON.stringify({ mode: pasteMode, text: pasteText }) });
      setPastePreview((data.blocks as unknown[]) ?? null);
    } catch (convertError) { notify(convertError instanceof Error ? convertError.message : "Could not convert text."); }
  }

  function updateBlock(index: number, value: string) {
    if (!selectedUnit) return;
    try {
      const parsed = JSON.parse(value) as unknown;
      const blocks = [...(selectedUnit.blocks ?? [])];
      blocks[index] = parsed;
      setSelectedUnit({ ...selectedUnit, blocks });
    } catch { /* Keep the raw JSON until it is valid. */ }
  }

  function moveBlock(index: number, offset: number) {
    if (!selectedUnit) return;
    const blocks = [...(selectedUnit.blocks ?? [])];
    const next = index + offset;
    if (next < 0 || next >= blocks.length) return;
    [blocks[index], blocks[next]] = [blocks[next], blocks[index]];
    setSelectedUnit({ ...selectedUnit, blocks });
  }

  if (selectedId && selectedCourse) {
    const batchStatus = batch?.status;
    const published = allUnits.filter((unit) => unit.status === "published" || !unit.status).length;
    const courseUnitsNeedReview = needsReviewCount;
    return <section className="summary-manager">
      <Link className="summary-back-pill" href="/admin/summaries"><ArrowLeft size={15} />All courses</Link>
      <header className="summary-course-header"><span className="summary-eyebrow">ADMIN / SUMMARIES · {selectedCourse.code}</span><h1>{selectedCourse.title}</h1></header>
      {batchStatus === "ready_for_review" && <div className="summary-banner amber"><Sparkles size={17}/><div><strong>AI draft ready for your review</strong><p>Written by {batch?.aiProvider ? batch.aiProvider[0].toUpperCase() + batch.aiProvider.slice(1) : "AI"} on {batch?.updatedAt ? new Date(batch.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "recently"}. Nothing is visible to students until you approve it.</p></div></div>}
      {batchStatus === "processing" && <div className="summary-banner blue"><div className="summary-spinner"/><div><strong>Generating… {batch?.progress?.totalUnits ? Math.round((batch.progress.processedUnits / batch.progress.totalUnits) * 100) : 0}%</strong><div className="summary-progress"><span style={{ width: `${batch?.progress?.totalUnits ? (batch.progress.processedUnits / batch.progress.totalUnits) * 100 : 0}%` }}/></div></div></div>}
      {batchStatus === "failed" && <div className="summary-banner red"><AlertTriangle size={17}/><div><strong>Generation failed</strong><p>{batch?.error ?? "The summary could not be generated."}</p></div><button onClick={() => selectedCourse && void generate(selectedCourse.id)}>Retry</button></div>}
      {batchStatus === "approved" && <div className="summary-banner green"><Check size={17}/><div><strong>Published</strong><p>Last approved {batch?.updatedAt ? new Date(batch.updatedAt).toLocaleDateString("en-GB") : "recently"}.</p></div></div>}
      <div className="summary-stats">
        <div><strong>{formatCount(modules.length, "module").replace(" ", "")}</strong><small>{modules.length === 1 ? "1 module" : `${formatCount(modules.length, "module")}`}</small></div>
        <div><strong>{allUnits.length}</strong><small>{formatCount(allUnits.length, "unit")}</small></div>
        <div className={courseUnitsNeedReview ? "amber" : ""}><strong>{courseUnitsNeedReview}</strong><small>Need review</small></div>
        <div><strong>{averageCoverage}%</strong><small>Coverage</small></div>
      </div>
      {!selectedUnit && <>
        <button className="summary-primary" onClick={() => { setNotifyStudents(published === 0); setApproveOpen(true); }}>Approve all ({formatCount(allUnits.length, "unit")})</button>
        <div className="summary-secondary-row"><button onClick={() => selectedCourse && void generate(selectedCourse.id)}>Regenerate</button><button onClick={() => void addModule()}><Plus size={14}/>Add module</button>{selectedCourse.legacy && <button onClick={() => notify("Open a legacy unit and choose Convert to blocks.")}>Convert legacy units to blocks (AI)</button>}</div>
        <div className="summary-module-filter" role="group" aria-label="Filter modules"><button className={moduleFilter === "all" ? "active" : ""} onClick={() => setModuleFilter("all")}>All</button><button className={moduleFilter === "needs-review" ? "active" : ""} onClick={() => setModuleFilter("needs-review")}>Needs review</button><button className={moduleFilter === "drafts" ? "active" : ""} onClick={() => setModuleFilter("drafts")}>Drafts</button><button className={moduleFilter === "published" ? "active" : ""} onClick={() => setModuleFilter("published")}>Published</button></div>
      </>}
      {!selectedUnit ? <div className="summary-module-list">
        {modules.map((module, moduleIndex) => {
          const moduleUnits = module.units.filter((unit) => moduleFilter === "all" || (moduleFilter === "needs-review" && (unit.needsReview?.length ?? 0) > 0) || (moduleFilter === "drafts" && unit.status === "draft") || (moduleFilter === "published" && (unit.status === "published" || !unit.status)));
          if (moduleFilter !== "all" && !moduleUnits.length) return null;
          const moduleNeedsReview = module.units.reduce((count, unit) => count + (unit.needsReview?.length ?? 0), 0);
          return <article className="summary-module-card" key={module.id}>
            <header><span className="summary-number">{String(moduleIndex + 1).padStart(2,"0")}</span><div><strong>{module.title}</strong><small>{formatCount(module.units.length, "unit")} · {moduleNeedsReview} need review</small></div><button className="summary-icon-button" aria-label={`Rename ${module.title}`} onClick={() => void renameModule(module)}><Pencil size={15}/></button><button className="summary-icon-button" aria-label="Move module up" disabled={moduleIndex === 0} onClick={() => void moveModule(module, -1)}>↑</button><button className="summary-icon-button" aria-label="Move module down" disabled={moduleIndex === modules.length - 1} onClick={() => void moveModule(module, 1)}>↓</button><button className="summary-icon-button" aria-label={`Delete ${module.title}`} onClick={() => void deleteModule(module)}><Trash2 size={15}/></button><button className="summary-icon-button" aria-label={expanded[module.id] ? "Collapse module" : "Expand module"} onClick={() => setExpanded((current) => ({ ...current, [module.id]: !current[module.id] }))}>{expanded[module.id] ? <ChevronDown size={17}/> : <ChevronRight size={17}/>}</button></header>
            {expanded[module.id] && <div className="summary-unit-list">{moduleUnits.map((unit, unitIndex) => {
              const coverage = coveragePercent(unit);
              const needs = unit.needsReview?.length ?? 0;
              const status = needs ? "Review" : unit.status === "published" || !unit.status ? (unit.source !== "ai" && (!unit.blocks || !unit.blocks.length) ? "Legacy" : "Published") : unit.status === "draft" ? "Draft" : "Rejected";
              const chipClass = status === "Draft" || status === "Review" ? "amber" : status === "Published" ? "green" : "grey";
              return <div className="summary-unit-row" key={unit.id}>
                <span className="summary-unit-number">{String(unitIndex + 1).padStart(2, "0")}</span><button className="summary-unit-open" onClick={() => { setSelectedModuleId(module.id); setSelectedUnit(unit); setTab("edit"); }}><span className="summary-unit-title"><strong>{unit.title}</strong></span><span className={`summary-status-chip ${chipClass}`}>{needs ? <AlertTriangle size={11}/> : null}{status}</span>{coverage !== null && <span className={`summary-coverage ${coverage >= 95 ? "green" : coverage >= 90 ? "amber" : "red"}`}>{coverage}%</span>}<ChevronRight size={16}/></button>
                <span className="summary-unit-actions"><button aria-label={`Approve ${unit.title}`} title="Approve" onClick={() => void approveUnitRow(unit)}>✓</button><button aria-label={`Reject ${unit.title}`} title="Reject" onClick={() => void rejectUnit(unit)}>×</button><button aria-label={`Move ${unit.title} up`} disabled={unitIndex === 0} onClick={() => void moveUnit(module, unit, -1)}>↑</button><button aria-label={`Move ${unit.title} down`} disabled={unitIndex === moduleUnits.length - 1} onClick={() => void moveUnit(module, unit, 1)}>↓</button><button aria-label={`Delete ${unit.title}`} title="Delete" onClick={() => void deleteUnit(unit)}><Trash2 size={13}/></button></span>
              </div>;
            })}<button className="summary-add-unit" onClick={() => void addUnit(module)}><Plus size={14}/>Add unit</button></div>}
          </article>;
        })}
      </div> : <div className="summary-editor">
        <header className="summary-editor-header"><button className="summary-back-inline" onClick={() => setSelectedUnit(null)}><ArrowLeft size={15}/>Back to module</button><div><span className="summary-eyebrow">UNIT · {selectedCourse.code}</span><input aria-label="Unit title" value={selectedUnit.title} onChange={(event) => setSelectedUnit({ ...selectedUnit, title: event.target.value })}/></div><span className="summary-status-chip amber">{selectedUnit.status === "published" ? "Published" : "Draft"} · {selectedUnit.source === "manual" ? "manual" : "AI"}</span></header>
        <div className="summary-tabs" role="tablist"><button role="tab" aria-selected={tab === "edit"} className={tab === "edit" ? "active" : ""} onClick={() => setTab("edit")}>Edit</button><button role="tab" aria-selected={tab === "preview"} className={tab === "preview" ? "active" : ""} onClick={() => setTab("preview")}>Preview</button><button role="tab" aria-selected={tab === "source"} className={tab === "source" ? "active" : ""} onClick={() => setTab("source")}>Source PDF</button></div>
        {(selectedUnit.needsReview?.length ?? 0) > 0 && <aside className="summary-needs-card"><strong>Needs attention</strong>{selectedUnit.needsReview?.map((item, index) => <div key={item.id ?? index}><p>Page {item.page ?? 1}: {item.reason}</p><button onClick={() => document.getElementById(`summary-block-${index}`)?.scrollIntoView({ behavior: "smooth" })}>Open block</button><button onClick={() => void resolveReview(item, "fixed")}>Fixed</button><button onClick={() => void resolveReview(item, "keep")}>Keep as is</button></div>)}</aside>}
        {tab === "edit" && <><div className="summary-editor-tools"><button onClick={() => setPasteOpen(true)}>Paste text</button><button onClick={() => { const blocks = [...(selectedUnit.blocks ?? []), { type: "section", heading: "New section", body: "" }]; setSelectedUnit({ ...selectedUnit, blocks }); }}>Add block</button></div><ol className="summary-block-list">{(selectedUnit.blocks ?? []).map((block, index) => <li id={`summary-block-${index}`} key={index}><div className="summary-block-head"><GripVertical size={14}/><strong>{String((block as { type?: string }).type ?? "block").replace("_", " ")}</strong><span>{JSON.stringify(block).slice(0, 70)}</span><button aria-label="Move block up" onClick={() => moveBlock(index, -1)}>↑</button><button aria-label="Move block down" onClick={() => moveBlock(index, 1)}>↓</button><button aria-label="Duplicate block" onClick={() => setSelectedUnit({ ...selectedUnit, blocks: [...(selectedUnit.blocks ?? []), block] })}>Duplicate</button><button aria-label="Delete block" onClick={() => setSelectedUnit({ ...selectedUnit, blocks: (selectedUnit.blocks ?? []).filter((_, blockIndex) => blockIndex !== index) })}><Trash2 size={14}/></button></div><textarea aria-label={`Block ${index + 1} JSON`} value={JSON.stringify(block, null, 2)} onChange={(event) => updateBlock(index, event.target.value)} /></li>)}</ol></>}
        {tab === "preview" && <div className="summary-preview"><p>{selectedUnit.title}</p>{(selectedUnit.blocks ?? []).map((block, index) => <pre key={index}>{JSON.stringify(block, null, 2)}</pre>)}</div>}
        {tab === "source" && <div className="summary-source"><p>Cleaned source text is stored with this unit. PDF page links are available through the existing signed Course Material download.</p><Link href={`/api/study-materials/download?courseId=${selectedCourse.id}&type=material`} target="_blank">Open source PDF</Link></div>}
        <div className="summary-sticky-actions"><span role="status">{draftSaved}</span><button onClick={() => void saveUnit()} disabled={saving}>Save draft</button><button className="primary" onClick={() => void approveUnit()} disabled={saving}>Approve unit</button></div>
      </div>}
      {pasteOpen && <div className="summary-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPasteOpen(false); }}><section className="summary-sheet" role="dialog" aria-modal="true" aria-labelledby="paste-title"><button className="summary-sheet-close" aria-label="Close" onClick={() => setPasteOpen(false)}><X size={17}/></button><h2 id="paste-title">Paste text</h2><textarea value={pasteText} onChange={(event) => setPasteText(event.target.value)} placeholder={"1. Introduction\n- First bullet\nParagraph text"} /><div className="summary-paste-options"><label><input type="radio" checked={pasteMode === "local"} onChange={() => setPasteMode("local")}/>Convert locally</label><label><input type="radio" checked={pasteMode === "ai"} onChange={() => setPasteMode("ai")}/>Organise with AI</label></div>{pastePreview && <pre className="summary-paste-preview">{JSON.stringify(pastePreview, null, 2)}</pre>}<div className="summary-sheet-actions"><button onClick={() => void convertPaste()}>{pasteMode === "ai" ? "Organise with AI" : "Convert"}</button>{pastePreview && <button className="primary" onClick={() => void applyPastePreview()}>Apply</button>}</div></section></div>}
      {approveOpen && <div className="summary-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setApproveOpen(false); }}><section className="summary-sheet" role="dialog" aria-modal="true" aria-labelledby="approve-title"><button className="summary-sheet-close" aria-label="Close" onClick={() => setApproveOpen(false)}><X size={17}/></button><h2 id="approve-title">Publish summary?</h2><p>{formatCount(modules.length, "module")}, {formatCount(allUnits.length, "unit")}, {needsReviewCount} need review.</p>{needsReviewCount > 0 && <div className="summary-warning">Some units still need attention. Published content remains visible until you approve changes.</div>}<label className="summary-checkbox"><input type="checkbox" checked={notifyStudents} onChange={(event) => setNotifyStudents(event.target.checked)}/>Notify students</label><div className="summary-sheet-actions"><button onClick={() => setApproveOpen(false)}>Cancel</button><button className="primary" disabled={saving} onClick={() => void approveAll()}>Approve</button></div></section></div>}
    </section>;
  }

  const filterCounts = {
    all: courses.length,
    "needs-review": courses.filter((course) => course.status === "ready_for_review").length,
    generating: courses.filter((course) => course.status === "generating").length,
    published: courses.filter((course) => course.status === "published").length,
    "no-summary": courses.filter((course) => course.status === "no_summary").length,
    failed: courses.filter((course) => course.status === "failed").length,
  };
  const filters: Array<[typeof filter, string]> = [["all", "All"], ["needs-review", "Ready for review"], ["generating", "Generating"], ["published", "Published"], ["no-summary", "No summary"], ["failed", "Failed"]];

  return <section className="summary-manager">
    <header className="summary-list-header"><h1>Course summaries</h1><p>Review AI drafts, approve them and manage modules and units.</p></header>
    <div className="summary-tiles"><div><strong>{filterCounts["needs-review"]}</strong><small>Ready for review</small></div><div><strong>{filterCounts.published}</strong><small>Published</small></div><div><strong>{filterCounts["no-summary"]}</strong><small>No summary</small></div></div>
    <div className="summary-search"><Search size={18}/><input aria-label="Search by course code or name" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by course code or name"/>{search && <button aria-label="Clear search" onClick={() => setSearch("")}><X size={16}/></button>}</div>
    <div className="summary-filter-row">{filters.map(([key, label]) => <button key={key} className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>{label}<span>{(filterCounts as Record<string, number>)[key]}</span></button>)}</div>
    {error && <div className="summary-error" role="alert"><span>{error}</span><button onClick={() => void loadCourses()}>Retry</button></div>}
    {loading ? <div className="summary-course-grid">{[0,1,2].map((item) => <div className="summary-course-skeleton" key={item}/>)}</div> : <div className="summary-course-grid">{filteredCourses.map((course) => {
      const progress = course.batch?.progress?.totalUnits ? Math.round((course.batch.progress.processedUnits / course.batch.progress.totalUnits) * 100) : 0;
      return <article className="summary-course-card" key={course.id} onClick={() => { setSelectedId(course.id); router.replace(`/admin/summaries?course=${encodeURIComponent(course.id)}${needsReviewParam ? "&filter=needs-review" : ""}`); }}>
        <div className="summary-course-main"><span className="summary-letter">{course.code.slice(0,1)}</span><div><strong>{course.code}</strong><h2>{course.title}</h2></div><ChevronRight size={17}/></div>
        <div className="summary-course-footer">{course.legacy && <span className="summary-status-chip grey">Legacy text</span>}<span className={`summary-status-chip ${course.status === "ready_for_review" ? "amber" : course.status === "generating" ? "blue" : course.status === "failed" ? "red" : course.status === "published" ? "green" : "grey"}`}>{course.status === "ready_for_review" && <Sparkles size={11}/>} {statusChip(course.status)}</span>{course.status === "generating" && <span className="summary-progress-label">{progress}%</span>}<small>{formatCount(course.moduleCount, "module")} · {formatCount(course.unitCount, "unit")}</small></div>
        {course.status === "no_summary" && (course.hasMaterialPdf ? <button className="summary-generate" onClick={(event) => { event.stopPropagation(); void generate(course.id); }}><Sparkles size={13}/>Generate with AI</button> : <Link className="summary-upload-link" href="/admin/study-materials" onClick={(event) => event.stopPropagation()}><Upload size={13}/>Upload course material first</Link>)}
        {course.status === "failed" && <button className="summary-generate" onClick={(event) => { event.stopPropagation(); void generate(course.id); }}>Retry</button>}
      </article>;
    })}{!filteredCourses.length && <div className="summary-no-results">No summaries found.</div>}</div>}
  </section>;
}
