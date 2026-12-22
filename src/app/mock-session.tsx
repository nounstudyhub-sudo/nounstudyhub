"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Check, Clock3, Flag, MoreHorizontal, Sparkles, X } from "lucide-react";
import styles from "./mock-session.module.css";

export type MockSessionQuestion = {
  id: string;
  position: number;
  questionType: "MCQ" | "FBQ" | "TF";
  question: string;
  options?: Partial<Record<"A" | "B" | "C" | "D", string | null>>;
};

type MockSessionProps = {
  variant: "past" | "ai";
  course: { id: string; code: string; title: string };
  questions: MockSessionQuestion[];
  attemptId: string;
  endsAt: string;
  durationMinutes: number;
  topic?: string;
  initialAnswers?: Record<string, string>;
  initialFlaggedQuestionIds?: string[];
  saveAnswer: (questionId: string, answer: string, position: number) => Promise<void>;
  reportQuestion?: (questionId: string, reason: string, note: string) => Promise<void>;
  submitMock: (answers: Record<string, string>, timeUsed: number) => Promise<void>;
  onLeave: () => void;
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export default function MockSession({
  variant,
  course,
  questions,
  attemptId,
  endsAt,
  durationMinutes,
  topic,
  initialAnswers = {},
  initialFlaggedQuestionIds = [],
  saveAnswer,
  reportQuestion,
  submitMock,
  onLeave,
}: MockSessionProps) {
  const cacheKey = `nounstudyhub_cached_exam_${attemptId}`;
  const initialCache = useMemo(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) as { answers?: Record<string, string>; current?: number; endsAt?: string } : null;
    } catch { return null; }
  }, [cacheKey]);

  const [current, setCurrent] = useState(initialCache?.current ?? 0);
  const [answers, setAnswers] = useState<Record<string, string>>({ ...initialAnswers, ...(initialCache?.answers ?? {}) });
  const [seconds, setSeconds] = useState(0);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [flaggedIds, setFlaggedIds] = useState(initialFlaggedQuestionIds);
  const [reporting, setReporting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [timeUp, setTimeUp] = useState(false);
  const [saved, setSaved] = useState("");
  const [banner, setBanner] = useState("");
  const stripRef = useRef<HTMLDivElement>(null);
  const secondsRef = useRef(0);
  const answersRef = useRef(answers);
  const submitLockRef = useRef(false);
  const fiveMinuteShownRef = useRef(false);
  const oneMinuteShownRef = useRef(false);
  const question = questions[current];
  const answeredCount = Object.keys(answers).filter((id) => answers[id]?.trim()).length;
  const reportedCount = flaggedIds.length;
  const endTime = initialCache?.endsAt ? Date.parse(initialCache.endsAt) : Date.parse(endsAt);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const persistCache = useCallback((nextAnswers: Record<string, string>, nextCurrent: number) => {
    try {
      window.localStorage.setItem(cacheKey, JSON.stringify({ answers: nextAnswers, current: nextCurrent, endsAt: new Date(endTime).toISOString() }));
    } catch { /* Cache failure must not interrupt the mock. */ }
  }, [cacheKey, endTime]);

  const submitAnswers = useCallback(async (timeUsedOverride?: number) => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setSubmitError("");
    const elapsed = Math.max(1, Math.min(durationMinutes * 60, durationMinutes * 60 - secondsRef.current));
    const timeUsed = timeUsedOverride ?? elapsed;
    try {
      await submitMock(answersRef.current, timeUsed);
      try { window.localStorage.removeItem(cacheKey); } catch { /* Ignore cache cleanup failure. */ }
    } catch (error) {
      submitLockRef.current = false;
      setSubmitError(error instanceof Error ? error.message : "Could not submit this mock.");
      setSubmitOpen(true);
    } finally {
      setSubmitting(false);
    }
  }, [answersRef, cacheKey, durationMinutes, submitMock]);

  useEffect(() => {
    const update = () => {
      const remaining = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
      secondsRef.current = remaining;
      setSeconds(remaining);
      if (remaining <= 300 && remaining > 60 && !fiveMinuteShownRef.current) {
        fiveMinuteShownRef.current = true;
        setBanner("5 minutes remaining");
      }
      if (remaining <= 60 && remaining > 0 && !oneMinuteShownRef.current) {
        oneMinuteShownRef.current = true;
        setBanner("1 minute remaining");
      }
      if (remaining === 0) {
        setTimeUp(true);
        void submitAnswers();
      }
    };
    update();
    const interval = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, [endTime, submitAnswers]);

  useEffect(() => {
    const tile = stripRef.current?.querySelector<HTMLButtonElement>(`[data-question-index="${current}"]`);
    tile?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [current]);

  useEffect(() => {
    persistCache(answers, current);
  }, [answers, current, persistCache]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.history.pushState({ ...window.history.state, mockAttempt: attemptId }, "");
    const onPopState = () => {
      if (window.confirm("Leave this mock? Your progress is saved")) onLeave();
      else window.history.pushState({ ...window.history.state, mockAttempt: attemptId }, "");
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
    };
  }, [attemptId, onLeave]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (event.key === "ArrowLeft") setCurrent((value) => Math.max(0, value - 1));
      if (event.key === "ArrowRight") setCurrent((value) => Math.min(questions.length - 1, value + 1));
      if (/^[a-dA-D]$/.test(event.key) && question?.questionType !== "FBQ") {
        const letter = event.key.toUpperCase();
        if (question.options?.[letter as "A" | "B" | "C" | "D"]) void setAnswer(letter);
      }
      if (event.key === "Enter" && current === questions.length - 1) setSubmitOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, question, questions.length]);

  async function setAnswer(value: string) {
    if (!question) return;
    const next = { ...answersRef.current, [question.id]: value };
    answersRef.current = next;
    setAnswers(next);
    persistCache(next, current);
    setSaved("Saving…");
    try {
      await saveAnswer(question.id, value, current);
      setSaved("Saved");
      window.setTimeout(() => setSaved((currentSaved) => currentSaved === "Saved" ? "" : currentSaved), 1800);
    } catch {
      setSaved("Saved locally — retrying");
      const retry = window.setInterval(async () => {
        try {
          await saveAnswer(question.id, value, current);
          setSaved("Saved");
          window.clearInterval(retry);
        } catch { /* Retry quietly. */ }
      }, 5000);
    }
  }

  async function sendReport() {
    if (!question || !reportQuestion || !reason) return;
    setReporting(true);
    try {
      await reportQuestion(question.id, reason, note);
      setFlaggedIds((currentIds) => currentIds.includes(question.id) ? currentIds : [...currentIds, question.id]);
      setReportOpen(false);
      setReason("");
      setNote("");
    } finally {
      setReporting(false);
    }
  }

  function reviewUnanswered() {
    const index = questions.findIndex((item) => !answersRef.current[item.id]?.trim());
    if (index >= 0) setCurrent(index);
    setSubmitOpen(false);
  }

  if (!question) return null;

  const timerClass = seconds <= 60 ? styles.timerUrgent : seconds <= 300 ? styles.timerWarning : styles.timerNormal;

  return (
    <div className={styles.mockPage}>
      <header className={styles.mockHeader}>
        <div className={styles.brandMark} aria-hidden="true">N</div>
        <div className={styles.wordmark}>NounStudyHub</div>
        <div className={styles.courseBlock}>
          <span>{course.code}</span>
          <strong>{course.title}</strong>
        </div>
        <div className={`${styles.timer} ${timerClass}`} aria-label={`${formatTime(seconds)} remaining`}>
          <Clock3 className={styles.timerIcon} size={16} aria-hidden="true" />
          <time>{formatTime(seconds)}</time>
        </div>
      </header>
      <div className={styles.progressTrack} role="progressbar" aria-label="Mock answer progress" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={answeredCount}>
        <span style={{ width: `${questions.length ? (answeredCount / questions.length) * 100 : 0}%` }} />
      </div>
      {banner && <div className={styles.liveBanner} aria-live="polite"><AlertCircle size={14} />{banner}</div>}
      <main className={styles.stage}>
        <div className={styles.counterRow}>
          <span>QUESTION {String(current + 1).padStart(2, "0")} <b>/ {String(questions.length).padStart(2, "0")}</b></span>
          <span><Sparkles size={14} /> Take your time</span>
        </div>
        {topic && variant === "ai" && <div className={styles.topicChip}>Topic: {topic}</div>}
        {variant === "ai" && <div className={styles.aiNotice}><Sparkles size={15} /><span>AI-generated questions, not official past questions. Results are saved in Mock History as AI Practice.</span><button aria-label="Dismiss notice" onClick={(event) => { const strip = event.currentTarget.parentElement; if (strip) strip.remove(); try { sessionStorage.setItem("ai-practice-notice-dismissed", "1"); } catch {} }}><X size={16}/></button></div>}
        <div className={styles.questionCard}>
          <div className={styles.typeRow}>
            <span>{question.questionType === "FBQ" ? "FILL IN THE BLANK" : "MULTIPLE CHOICE"}</span>
            {variant === "past" ? <div className={styles.typeActions}>
              <button type="button" className={styles.menuButton} aria-label="Mock menu" onClick={() => setMenuOpen((open) => !open)}>•••</button>
              {menuOpen && <button type="button" className={styles.leaveButton} onClick={() => { if (window.confirm("Leave this mock? Your progress is saved")) onLeave(); }}>Leave mock</button>}
              <button type="button" className={styles.reportButton} disabled={flaggedIds.includes(question.id) || reporting} onClick={() => setReportOpen(true)}>{flaggedIds.includes(question.id) ? <><Check size={14}/>Reported</> : <><Flag size={14}/>Report</>}</button>
            </div> : <span className={styles.aiBadge}><Sparkles size={12}/>AI practice</span>}
          </div>
          <h1>{question.question}</h1>
          {question.questionType === "FBQ" ? (
            <label className={styles.fbq}>
              <span>Your answer</span>
              <input value={answers[question.id] ?? ""} onChange={(event) => void setAnswer(event.target.value)} placeholder="Type your answer" />
            </label>
          ) : (
            <div className={styles.options} role="radiogroup" aria-label="Answer options">
              {(["A", "B", "C", "D"] as const).map((letter) => {
                const text = question.options?.[letter];
                if (typeof text !== "string") return null;
                const selected = answers[question.id] === letter;
                return <label className={`${styles.option}${selected ? ` ${styles.selected}` : ""}`} key={letter}>
                  <input type="radio" name={`mock-question-${question.id}`} checked={selected} onChange={() => void setAnswer(letter)} />
                  <span className={styles.radio} aria-hidden="true" />
                  <span className={styles.letter}>{letter}</span>
                  <span className={styles.optionText}>{text}</span>
                </label>;
              })}
            </div>
          )}
          {variant === "ai" && <button type="button" className={styles.quietProblem} onClick={() => setReportOpen(true)}>Something wrong with this question?</button>}
          {saved && <span className={styles.saved} role="status">{saved}</span>}
        </div>
        <div className={styles.navigation}>
          <button type="button" className={styles.secondary} disabled={current === 0} onClick={() => setCurrent((value) => Math.max(0, value - 1))}>&larr; Previous</button>
          {current === questions.length - 1
            ? <button type="button" className={styles.primary} onClick={() => setSubmitOpen(true)}>Review and submit</button>
            : <button type="button" className={styles.primary} onClick={() => setCurrent((value) => Math.min(questions.length - 1, value + 1))}>Next &rarr;</button>}
        </div>
        <section className={styles.palette}>
          <div className={styles.paletteHeader}><strong>Questions</strong><span>{answeredCount} of {questions.length} answered</span></div>
          <div className={styles.paletteStrip} ref={stripRef}>
            {questions.map((item, index) => {
              const isCurrent = index === current;
              const isAnswered = Boolean(answers[item.id]?.trim());
              const isReported = variant === "past" && flaggedIds.includes(item.id);
              const tileClass = isCurrent ? styles.current : isReported ? styles.reported : isAnswered ? styles.answered : styles.unanswered;
              return <button type="button" key={item.id} data-question-index={index} className={`${styles.paletteTile} ${tileClass}`} aria-current={isCurrent ? "step" : undefined} aria-label={`Go to question ${index + 1}${isAnswered ? ", answered" : ", unanswered"}${isReported ? ", reported" : ""}`} onClick={() => setCurrent(index)}>
                {index + 1}
                {isReported && !isCurrent && <span className={styles.reportDot} />}
              </button>;
            })}
          </div>
          <div className={styles.legend}>
            <span><i className={styles.legendAnswered}/>Answered</span><span><i className={styles.legendCurrent}/>Current</span>{variant === "past" && <span><i className={styles.legendReported}/>Reported</span>}<span><i className={styles.legendUnanswered}/>Unanswered</span>
          </div>
        </section>
        <button type="button" className={styles.submitButton} onClick={() => setSubmitOpen(true)} disabled={submitting}>Submit Mock →</button>
      </main>

      {submitOpen && (
        <div className={styles.sheetBackdrop} role="presentation">
          <section className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="mock-submit-title">
            <button type="button" className={styles.sheetClose} aria-label="Close" onClick={() => setSubmitOpen(false)}><X size={17}/></button>
            <h2 id="mock-submit-title">Submit this mock?</h2>
            <p>
              <strong>{answeredCount}</strong> answered &middot; <strong>{questions.length - answeredCount}</strong> unanswered
              {variant === "past" && <> &middot; <strong>{reportedCount}</strong> reported</>}
            </p>
            {submitError && <p className={styles.submitError} role="alert">{submitError}</p>}
            <div className={styles.sheetActions}>
              <button type="button" onClick={reviewUnanswered}>Review unanswered</button>
              <button type="button" className={styles.primary} disabled={submitting} onClick={() => void submitAnswers()}>{submitting ? "Submitting…" : "Submit now"}</button>
            </div>
          </section>
        </div>
      )}

      {reportOpen && variant === "past" && <div className={styles.sheetBackdrop} role="presentation"><section className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="report-title"><button className={styles.sheetClose} aria-label="Close" onClick={() => setReportOpen(false)}><X size={17}/></button><h2 id="report-title">Report this question</h2><div className={styles.reasonChips}>{["Wrong answer","Typo or unclear","Options incorrect","Other"].map((item) => <button type="button" key={item} className={reason === item ? styles.reasonSelected : ""} onClick={() => setReason(item)}>{item}</button>)}</div><label className={styles.noteLabel}>Note (optional)<textarea maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} /><small>{note.length}/300</small></label><div className={styles.sheetActions}><button type="button" onClick={() => setReportOpen(false)}>Cancel</button><button type="button" className={styles.primary} disabled={!reason || reporting} onClick={() => void sendReport()}>{reporting ? "Sending…" : "Send report"}</button></div></section></div>}

      {timeUp && <div className={styles.sheetBackdrop} role="presentation"><section className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="time-up-title"><h2 id="time-up-title">Time is up</h2><p>Your mock is being submitted.</p><button type="button" className={styles.primary} onClick={() => void submitAnswers()} disabled={submitting}>View results</button></section></div>}
    </div>
  );
}
