"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronRight } from "lucide-react";
import styles from "./module-page.module.css";

type ModuleUnit = { id: string; title: string; hasContent: boolean };
type ModulePageProps =
  | { state: "not-found" | "error"; courseHref: string; courseCode: string }
  | {
      state: "ready";
      courseHref: string;
      courseCode: string;
      courseId: string;
      moduleId: string;
      moduleTitle: string;
      moduleNumber: number;
      units: ModuleUnit[];
      viewedUnitIds: string[];
      hasUnitProgress: boolean;
      previousModuleId: string | null;
      nextModuleId: string | null;
    };

function formatCount(count: number, singular: string, plural = `${singular}s`) {
  return `${new Intl.NumberFormat("en").format(count)} ${count === 1 ? singular : plural}`;
}

export default function ModulePageClient(props: ModulePageProps) {
  const router = useRouter();

  if (props.state !== "ready") {
    const courseHref = props.courseCode ? props.courseHref : "/courses/all";
    const backLabel = props.courseCode ? `Back to ${props.courseCode}` : "Back to courses";
    return <main className={styles.page}>
      <Link className={styles.backLink} href={courseHref}>
        <span className={styles.backPill}><ArrowLeft size={15} aria-hidden="true" />{backLabel}</span>
      </Link>
      {props.state === "not-found"
        ? <section className={styles.stateCard} role="alert">
            <BookOpen size={24} aria-hidden="true" />
            <h1>Module not found</h1>
            <p>This module is unavailable.</p>
            <Link className={styles.secondaryLink} href={courseHref}>Back to {props.courseCode || "courses"}</Link>
          </section>
        : <section className={styles.stateCard} role="alert">
            <BookOpen size={24} aria-hidden="true" />
            <h1>Could not load this module</h1>
            <p>Please try again.</p>
            <button type="button" className={styles.retryButton} onClick={() => router.refresh()}>Retry</button>
          </section>}
    </main>;
  }

  const {
    courseHref,
    courseCode,
    courseId,
    moduleId,
    moduleTitle,
    moduleNumber,
    units,
    viewedUnitIds,
    hasUnitProgress,
    previousModuleId,
    nextModuleId,
  } = props;
  const viewed = new Set(viewedUnitIds);
  const availableUnits = units.filter((unit) => unit.hasContent);
  const readCount = units.filter((unit) => unit.hasContent && viewed.has(unit.id)).length;
  const availableReadCount = availableUnits.filter((unit) => viewed.has(unit.id)).length;
  const firstUnreadUnit = availableUnits.find((unit) => !viewed.has(unit.id)) ?? null;
  const allAvailableUnitsRead = availableUnits.length > 0 && !firstUnreadUnit;
  const targetUnit = allAvailableUnitsRead ? availableUnits[0] : firstUnreadUnit ?? availableUnits[0];
  const upNextUnitId = hasUnitProgress ? firstUnreadUnit?.id : undefined;
  const continueLabel = !targetUnit
    ? "Coming soon"
    : availableReadCount === 0
      ? "Start learning"
      : allAvailableUnitsRead
        ? "Review from the start"
        : "Continue learning";
  const progressPercent = units.length ? Math.round((readCount / units.length) * 100) : 0;
  const moduleHref = (id: string) => `/courses/${courseId}/modules/${id}`;
  const unitHref = (id: string) => `${moduleHref(moduleId)}/units/${id}`;

  function markUnitOpened(unitId: string) {
    void fetch("/api/study-progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, moduleId, unitId }),
    }).catch(() => undefined);
  }

  function markModuleOpened(nextModuleId: string) {
    void fetch("/api/study-progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, moduleId: nextModuleId }),
    }).catch(() => undefined);
  }

  return <main className={styles.page}>
    <Link className={styles.backLink} href={courseHref}>
      <span className={styles.backPill}><ArrowLeft size={15} aria-hidden="true" />Back to {courseCode}</span>
    </Link>

    <article className={styles.moduleCard}>
      <div className={styles.moduleHeading}>
        <span className={styles.moduleNumber}>{String(moduleNumber).padStart(2, "0")}</span>
        <div className={styles.moduleTitle}>
          <span className={styles.eyebrow}>MODULE {moduleNumber} · {courseCode}</span>
          <h1>{moduleTitle}</h1>
        </div>
      </div>
      <div className={styles.unitCount}>{formatCount(units.length, "unit")}</div>
      {hasUnitProgress && units.length > 0 && <div className={styles.progress}>
        <div className={styles.progressLabels}>
          <span>Your progress</span>
          <span>{readCount} of {units.length} units read</span>
        </div>
        <div className={styles.progressTrack} role="progressbar" aria-label="Module reading progress" aria-valuemin={0} aria-valuemax={units.length} aria-valuenow={readCount}>
          <span style={{ width: `${progressPercent}%` }} />
        </div>
      </div>}
      {units.length > 0 && (targetUnit
        ? <Link className={styles.primaryLink} href={unitHref(targetUnit.id)} onClick={() => markUnitOpened(targetUnit.id)}>
            {continueLabel}<ArrowRight size={17} aria-hidden="true" />
          </Link>
        : <button className={`${styles.primaryLink} ${styles.primaryDisabled}`} type="button" disabled>
            {continueLabel}<ArrowRight size={17} aria-hidden="true" />
          </button>)}
    </article>

    <section className={styles.unitsSection} aria-labelledby="module-units-heading">
      <header className={styles.sectionHeading}>
        <h2 id="module-units-heading">Units</h2>
        <p>Work through them in order.</p>
      </header>
      {!units.length
        ? <div className={styles.emptyCard}>
            <span className={styles.emptyIcon}><BookOpen size={22} aria-hidden="true" /></span>
            <h3>No units yet</h3>
            <p>Units will appear here once they are added.</p>
            <Link className={styles.secondaryLink} href={courseHref}>Back to {courseCode}</Link>
          </div>
        : <ol className={styles.unitList}>
            {units.map((unit, index) => {
              const isRead = unit.hasContent && viewed.has(unit.id);
              const isUpNext = unit.hasContent && unit.id === upNextUnitId;
              const status = !unit.hasContent
                ? "Coming soon"
                : !hasUnitProgress
                  ? ""
                  : isRead
                    ? "Read"
                    : isUpNext
                      ? "Up next"
                      : "Not started";
              const rowClass = `${styles.unitRow}${isUpNext ? ` ${styles.upNextRow}` : ""}${!unit.hasContent ? ` ${styles.comingSoonRow}` : ""}`;
              const content = <>
                <span className={`${styles.unitNumber}${isRead ? ` ${styles.readNumber}` : ""}${isUpNext ? ` ${styles.upNextNumber}` : ""}`}>
                  {isRead ? <Check size={17} aria-hidden="true" /> : String(index + 1)}
                </span>
                <span className={styles.unitText}>
                  <strong>Unit {index + 1} · {unit.title}</strong>
                  {status && <small className={isRead ? styles.readStatus : isUpNext ? styles.upNextStatus : styles.mutedStatus}>{status}</small>}
                </span>
                {isUpNext
                  ? <span className={styles.continuePill}>Continue</span>
                  : unit.hasContent && <ChevronRight className={styles.chevron} size={18} aria-hidden="true" />}
              </>;

              return <li key={unit.id}>
                {unit.hasContent
                  ? <Link
                      className={rowClass}
                      href={unitHref(unit.id)}
                      aria-current={isUpNext ? "step" : undefined}
                      onClick={() => markUnitOpened(unit.id)}
                    >{content}</Link>
                  : <div className={rowClass} aria-disabled="true">{content}</div>}
              </li>;
            })}
          </ol>}
    </section>

    <nav className={styles.moduleNavigation} aria-label="Module navigation">
      {previousModuleId
        ? <Link className={styles.navLink} href={moduleHref(previousModuleId)} onClick={() => markModuleOpened(previousModuleId)}><ArrowLeft size={16} aria-hidden="true" />Previous module</Link>
        : <button className={styles.navLink} type="button" disabled><ArrowLeft size={16} aria-hidden="true" />Previous module</button>}
      {nextModuleId
        ? <Link className={styles.navLink} href={moduleHref(nextModuleId)} onClick={() => markModuleOpened(nextModuleId)}>Next module<ArrowRight size={16} aria-hidden="true" /></Link>
        : <button className={styles.navLink} type="button" disabled>Next module<ArrowRight size={16} aria-hidden="true" /></button>}
    </nav>
  </main>;
}
