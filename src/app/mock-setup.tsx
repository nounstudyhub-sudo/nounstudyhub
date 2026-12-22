"use client";

import { useState } from "react";
import styles from "./mock-setup.module.css";

type MockSetupCourse = {
  id: string;
  code: string;
  title: string;
  questionCount: number;
  mcqAvailable?: number;
  fbqAvailable?: number;
  mixedAvailable?: number;
};

type QuestionType = "MCQ" | "FBQ" | "MIXED";

function PencilIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13.5 6.5l4 4M4 20l4.2-1 9.7-9.7a2.8 2.8 0 0 0-4-4L4.2 15 3 20h1Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

function CheckIcon() {
  return <svg className={styles.checkIcon} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8"/><path d="M7.5 12.2l3 3 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

export default function MockSetup({
  course,
  onBack,
  onStart,
}: {
  course: MockSetupCourse;
  onBack: () => void;
  onStart: (count: number, minutes: number, questionType: QuestionType) => void | Promise<void>;
}) {
  const available = Math.max(0, course.questionCount);
  const typeAvailable: Record<QuestionType, number> = {
    MCQ: course.mcqAvailable ?? available,
    FBQ: course.fbqAvailable ?? available,
    MIXED: course.mixedAvailable ?? available,
  };
  const [count, setCount] = useState(Math.min(20, available));
  const [minutes, setMinutes] = useState(20);
  const [questionType, setQuestionType] = useState<QuestionType>("MIXED");
  const [customOpen, setCustomOpen] = useState(false);
  const [customText, setCustomText] = useState("20");
  const [timeCustom, setTimeCustom] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");

  const typeLimit = typeAvailable[questionType];
  const effectiveCount = Math.min(count, typeLimit);
  const countValid = count >= 1 && count <= available && count <= typeLimit;
  const customValue = Number(customText);
  const customValid = Number.isInteger(customValue) && customValue >= 1 && customValue <= Math.min(available, typeLimit);
  const typeLabel = questionType === "MCQ" ? "Multiple choice" : questionType === "FBQ" ? "Fill in blank" : "Mixed";

  function recommended(nextCount: number) {
    if (nextCount === 10) return 10;
    if (nextCount === 20) return 20;
    if (nextCount === 50) return 45;
    if (nextCount === 70) return 60;
    if (nextCount === 100) return 90;
    return Math.max(10, Math.min(1440, Math.ceil(nextCount / 10) * 10));
  }

  function pickPreset(nextCount: number) {
    setCustomOpen(false);
    setCount(nextCount);
    setCustomText(String(nextCount));
    if (!timeCustom) setMinutes(recommended(nextCount));
  }

  function applyCustom(value: number) {
    if (!Number.isInteger(value)) return;
    const safeValue = Math.max(1, Math.min(value, available));
    setCount(safeValue);
    setCustomText(String(value));
    if (!timeCustom) setMinutes(recommended(safeValue));
  }

  async function start() {
    if (!countValid || starting || minutes < 5 || minutes > 1440) return;
    setStarting(true);
    setStartError("");
    try {
      await onStart(effectiveCount, minutes, questionType);
    } catch (error) {
      setStartError(error instanceof Error ? error.message : "Could not start this mock.");
    } finally {
      setStarting(false);
    }
  }

  if (available === 0) {
    return (
      <div className={styles.page}>
        <button type="button" className={styles.backLink} onClick={onBack}><span aria-hidden="true">&larr;</span> Back to {course.code}</button>
        <section className={styles.emptyState}>
          <h1>No questions in this bank yet</h1>
          <button type="button" onClick={onBack}>Back to course</button>
        </section>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <button type="button" className={styles.backLink} onClick={onBack}><span aria-hidden="true">&larr;</span> Back to {course.code}</button>
      <header className={styles.heading}>
        <div className={styles.eyebrow}>MOCK SETUP</div>
        <h1>Ready when you are.</h1>
        <p>Set your pace for <strong>{course.code} &middot; {course.title}.</strong></p>
      </header>

      <section className={styles.setupCard}>
        <div className={styles.section}>
          <div className={styles.sectionHeader}>
            <div><span className={styles.stepNumber}>1</span><h2>How many questions?</h2></div>
            <small>{available} available</small>
          </div>
          <div className={styles.questionGrid} role="radiogroup" aria-label="Number of questions">
            {[10, 20, 50, 70, 100].map((preset) => {
              const disabled = preset > available;
              const selected = !customOpen && count === preset;
              const label = (preset === 70 || preset === 100) && available === preset
                ? "Full bank"
                : preset === 70
                  ? "Recommended"
                  : preset === 10
                    ? "Quick drill"
                    : preset === 20
                      ? "Short set"
                      : preset === 50
                        ? "Long set"
                        : "Large set";
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`${styles.countTile}${selected ? ` ${styles.selectedTile}` : ""}`}
                  disabled={disabled}
                  onClick={() => pickPreset(preset)}
                  key={preset}
                >
                  <strong>{preset}</strong>
                  <span>{disabled ? `Only ${available} available` : label}</span>
                </button>
              );
            })}
            <button type="button" role="radio" aria-checked={customOpen} className={`${styles.customTile}${customOpen ? ` ${styles.customSelected}` : ""}`} onClick={() => setCustomOpen(true)}>
              <PencilIcon />
              <span>Custom</span>
            </button>
          </div>
          {customOpen && (
            <div className={styles.customControl}>
              <button type="button" aria-label="Decrease custom question count" disabled={customValue <= 1} onClick={() => applyCustom(Math.max(1, customValue - 1))}>−</button>
              <input
                aria-label="Custom question count"
                type="number"
                inputMode="numeric"
                min={1}
                max={Math.min(available, typeLimit)}
                value={customText}
                onChange={(event) => {
                  setCustomText(event.target.value);
                  const value = Number(event.target.value);
                  if (Number.isInteger(value) && value >= 1) applyCustom(value);
                }}
              />
              <button type="button" aria-label="Increase custom question count" disabled={customValue >= Math.min(available, typeLimit)} onClick={() => applyCustom(Math.min(Math.min(available, typeLimit), customValue + 1))}>+</button>
            </div>
          )}
          {customOpen && !customValid && <p className={styles.inlineError}>Enter 1–{Math.min(available, typeLimit)} questions.</p>}
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}><span className={styles.stepNumber}>2</span><h2>Time limit</h2></div>
          <div className={styles.stepper}>
            <button type="button" aria-label="Decrease time by 5 minutes" disabled={minutes <= 5} onClick={() => { setTimeCustom(true); setMinutes((value) => Math.max(5, value - 5)); }}>−</button>
            <div>
              <strong>{minutes} min</strong>
              {timeCustom
                ? <><span>Custom time</span><button type="button" className={styles.resetTime} onClick={() => { setTimeCustom(false); setMinutes(recommended(count)); }}>Reset to recommended</button></>
                : <span>Recommended for {count} questions</span>}
            </div>
            <button type="button" aria-label="Increase time by 5 minutes" disabled={minutes >= 1440} onClick={() => { setTimeCustom(true); setMinutes((value) => Math.min(1440, value + 5)); }}>+</button>
          </div>
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}><span className={styles.stepNumber}>3</span><h2>Question type</h2></div>
          <div className={styles.typeControl} role="radiogroup" aria-label="Question type">
            {([
              ["MCQ", "Multiple choice"],
              ["FBQ", "Fill in blank"],
              ["MIXED", "Mixed"],
            ] as const).map(([value, label]) => (
              <button
                type="button"
                role="radio"
                aria-checked={questionType === value}
                disabled={typeAvailable[value] === 0}
                className={questionType === value ? styles.typeSelected : ""}
                onClick={() => {
                  setQuestionType(value);
                  const limit = typeAvailable[value];
                  if (count > limit) {
                    setCount(Math.max(1, limit));
                    setCustomText(String(Math.max(1, limit)));
                  }
                }}
                key={value}
              >{label}</button>
            ))}
          </div>
          {count > typeLimit && <p className={styles.inlineError}>Only {typeLimit} questions are available for this type.</p>}
        </div>

        <div className={styles.reassurance}><CheckIcon /><span>Questions are randomly selected. Correct answers stay hidden until you submit.</span></div>
      </section>

      <section className={styles.actionCard}>
        <p>{effectiveCount} questions &middot; {minutes} min &middot; {typeLabel}</p>
        {startError && <div className={styles.startError} role="alert"><span>{startError}</span><button type="button" onClick={() => void start()}>Retry</button></div>}
        <button type="button" className={styles.startButton} disabled={!countValid || starting || minutes < 5 || minutes > 1440} onClick={() => void start()}>
          {starting ? <><span className={styles.spinner}/>Starting…</> : <>Start mock <span aria-hidden="true">&rarr;</span></>}
        </button>
      </section>
    </div>
  );
}
