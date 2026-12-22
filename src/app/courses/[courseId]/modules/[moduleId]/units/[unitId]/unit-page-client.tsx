"use client";

import Link from "next/link";
import { useEffect } from "react";
import katex from "katex";
import { ArrowLeft, ArrowRight, Bookmark, BookOpen, Check, ChevronRight, Lightbulb, Pencil, Sparkles } from "lucide-react";
import type { SummaryBlock } from "@/lib/summary-blocks";
import styles from "./unit-page.module.css";

type Props =
  | { state: "not-found"; courseHref: string }
  | {
      state: "ready";
      courseId: string;
      courseCode: string;
      moduleId: string;
      moduleTitle: string;
      unitId: string;
      unitTitle: string;
      unitNumber: number;
      unitCount: number;
      blocks: SummaryBlock[];
      previousUnitId: string | null;
      nextUnitId: string | null;
      readCount: number;
      isRead: boolean;
    };

function formatCount(count: number) {
  return `${new Intl.NumberFormat("en").format(count)} ${count === 1 ? "unit" : "units"}`;
}

function Formula({ expression, label }: { expression: string; label?: string }) {
  let html = "";
  try {
    html = katex.renderToString(expression, { throwOnError: false, strict: false, output: "htmlAndMathml" });
  } catch {
    html = "";
  }
  return <div className={styles.formulaBlock}>
    <span className={styles.blockLabel}>{label ? `FORMULA · ${label}` : "FORMULA"}</span>
    {html ? <div className={styles.formulaExpression} dangerouslySetInnerHTML={{ __html: html }} /> : <div className={styles.formulaPlain}>{expression}</div>}
  </div>;
}

export default function UnitPageClient(props: Props) {
  useEffect(() => {
    if (props.state !== "ready") return;
    void fetch("/api/study-progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId: props.courseId, moduleId: props.moduleId, unitId: props.unitId }),
    }).catch(() => undefined);
  }, [props]);

  if (props.state !== "ready") {
    return <main className={styles.page}>
      <Link className={styles.backLink} href={props.courseHref}><span className={styles.backPill}><ArrowLeft size={15} aria-hidden="true" />Back to course</span></Link>
      <section className={styles.stateCard} role="alert"><BookOpen size={24} aria-hidden="true" /><h1>Unit not found</h1><p>This unit is unavailable.</p></section>
    </main>;
  }

  const courseHref = `/courses/${props.courseId}`;
  const moduleHref = `/courses/${props.courseId}/modules/${props.moduleId}`;
  const previousHref = props.previousUnitId ? `${moduleHref}/units/${props.previousUnitId}` : null;
  const nextHref = props.nextUnitId ? `${moduleHref}/units/${props.nextUnitId}` : null;
  const progressPercent = props.unitCount ? Math.round((props.readCount / props.unitCount) * 100) : 0;
  const definitions = props.blocks.find((block) => block.type === "definitions");
  const recap = [...props.blocks].reverse().find((block) => block.type === "recap");

  return <main className={styles.page}>
    <Link className={styles.backLink} href={moduleHref}><span className={styles.backPill}><ArrowLeft size={15} aria-hidden="true" />{props.courseCode}</span></Link>

    <article className={styles.unitHeader}>
      <div className={styles.headerTop}>
        <span className={styles.eyebrow}>UNIT {props.unitNumber} OF {props.unitCount} · {props.courseCode}</span>
        {props.isRead && <span className={styles.readChip}><Check size={12} aria-hidden="true" />Read</span>}
      </div>
      <h1>{props.unitTitle}</h1>
      <div className={styles.metaRow}>
        <span>{formatCount(props.unitCount)}</span>
        <span>6 min read</span>
      </div>
      <div className={styles.progressTrack} role="progressbar" aria-label="Unit reading progress" aria-valuemin={0} aria-valuemax={props.unitCount} aria-valuenow={props.readCount}>
        <span style={{ width: `${progressPercent}%` }} />
      </div>
      <ol className={styles.stepBar} aria-label="Unit progress">
        {Array.from({ length: props.unitCount }, (_, index) => <li key={index} className={index + 1 === props.unitNumber ? styles.stepActive : index + 1 < props.unitNumber ? styles.stepRead : ""}><span>{index + 1}</span></li>)}
      </ol>
    </article>

    {definitions?.type === "definitions" && <section className={styles.definitionsCard} aria-labelledby="key-definitions-title">
      <h2 id="key-definitions-title"><Bookmark size={18} aria-hidden="true" />Key definitions</h2>
      <div className={styles.definitionList}>
        {definitions.items.map((item, index) => <div className={styles.definitionRow} key={`${item.term}-${index}`}><strong>{item.term}</strong><p>{item.meaning}</p></div>)}
      </div>
    </section>}

    <article className={styles.contentCard}>
      {props.blocks.filter((block) => block.type !== "definitions" && block.type !== "recap").map((block, index) => {
        if (block.type === "section") return <section className={styles.sectionBlock} key={index}><h2>{block.heading}</h2><p>{block.body}</p></section>;
        if (block.type === "formula") return <Formula key={index} expression={block.expression} label={block.label} />;
        if (block.type === "table") return <div className={styles.tableBlock} key={index}>
          {block.caption && <h3>{block.caption}</h3>}
          <div className={styles.tableScroll}><table><thead><tr>{block.columns.map((column, columnIndex) => <th key={columnIndex}>{column}</th>)}</tr></thead><tbody>{block.rows.map((row, rowIndex) => <tr className={block.highlightRows.includes(rowIndex) ? styles.highlightRow : ""} key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>
        </div>;
        if (block.type === "compare") return <div className={styles.compareBlock} key={index}><div><h3>{block.leftTitle}</h3><p>{block.leftText}</p></div><div><h3>{block.rightTitle}</h3><p>{block.rightText}</p></div></div>;
        if (block.type === "steps") return <div className={styles.stepsBlock} key={index}>{block.intro && <p>{block.intro}</p>}<ol>{block.items.map((item, itemIndex) => <li key={itemIndex}><span>{itemIndex + 1}</span><div>{item.text}{item.formula && <Formula expression={item.formula} />}</div></li>)}</ol></div>;
        if (block.type === "callout") {
          const labels = { key_point: "KEY POINT", example: "EXAMPLE", exam_tip: "EXAM TIP", note: "NOTE" };
          return <aside className={`${styles.callout} ${styles[block.kind]}`} key={index}><Lightbulb size={16} aria-hidden="true" /><span><strong>{labels[block.kind]}</strong><p>{block.text}</p></span></aside>;
        }
        if (block.type === "list") return <ul className={block.style === "numbered" ? styles.numberedList : styles.bulletList} key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul>;
        if (block.type === "image") return <figure className={styles.imageBlock} key={index}><img src={block.src} alt={block.alt} />{block.caption && <figcaption>{block.caption}</figcaption>}</figure>;
        return null;
      })}
      {!props.blocks.length && <p>No published summary content is available yet.</p>}
    </article>

    {recap?.type === "recap" && recap.items.length > 0 && <aside className={styles.recapCard}>
      <h2><span aria-hidden="true">◆</span>Key points to remember</h2>
      <ul>{recap.items.map((item, index) => <li key={index}><Check size={16} aria-hidden="true" /><span>{item}</span></li>)}</ul>
    </aside>}

    <section className={styles.helpCard} aria-labelledby="need-more-help-title">
      <h2 id="need-more-help-title">Need more help?</h2>
      <Link href={`/dashboard?view=ai-chat&course=${encodeURIComponent(props.courseId)}&topic=${encodeURIComponent(props.unitTitle)}`} className={styles.helpRow}>
        <span className={styles.helpIcon}><Sparkles size={16} aria-hidden="true" /></span><span><strong>Ask AI tutor about this unit</strong><small>Get a step-by-step explanation.</small></span><ChevronRight size={17} aria-hidden="true" />
      </Link>
      <Link href={`/dashboard?view=ai-practice&course=${encodeURIComponent(props.courseId)}&topic=${encodeURIComponent(props.unitTitle)}`} className={styles.helpRow}>
        <span className={styles.helpIcon}><Pencil size={16} aria-hidden="true" /></span><span><strong>Practise this topic</strong><small>Try AI questions on {props.unitTitle.toLowerCase()}.</small></span><ChevronRight size={17} aria-hidden="true" />
      </Link>
    </section>

    <nav className={styles.unitNavigation} aria-label="Unit navigation">
      {previousHref ? <Link className={styles.navLink} href={previousHref}><ArrowLeft size={16} aria-hidden="true" />Previous</Link> : <button className={styles.navLink} type="button" disabled><ArrowLeft size={16} aria-hidden="true" />Previous</button>}
      {nextHref ? <Link className={`${styles.navLink} ${styles.nextLink}`} href={nextHref}>Next unit<ArrowRight size={16} aria-hidden="true" /></Link> : <Link className={`${styles.navLink} ${styles.nextLink}`} href={moduleHref}>Finish module<ArrowRight size={16} aria-hidden="true" /></Link>}
    </nav>
  </main>;
}
