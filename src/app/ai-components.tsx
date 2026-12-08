"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowDown, ArrowRight, ArrowUp, BookOpen, Check, ChevronDown, ChevronRight, ClipboardCheck, Clock, Copy, ImagePlus, LoaderCircle, RefreshCw, Search, Sparkles, TrendingUp, Trash2, X } from "lucide-react";
import practiceStyles from "./ai-practice.module.css";

export type AiCourse = { id: string; code: string; title: string; favorite?: boolean };
type ChatImage = { mimeType: string; data: string };
type Message = { role: "user" | "assistant"; content: string; image?: ChatImage; createdAt?: string };
type Usage = { used: number; limit: number; remaining: number; day: string };
type PracticeQuestion = {
  question: string;
  questionType: "MCQ" | "FBQ" | "TF";
  options: Partial<Record<"A" | "B" | "C" | "D", string>>;
  correctAnswer: string;
  explanation: string;
  sourceType: "pdf_material" | "academic_fallback";
  sourcePages: number[];
};

async function requestAi<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(data.error || "The AI request could not be completed.");
  return data;
}

export function AiExplainButton({ attemptId, questionId }: { attemptId: string; questionId: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState("");
  const [databaseAnswer, setDatabaseAnswer] = useState<{ letter: string; text: string; questionType: "MCQ" | "FBQ" | "TF" } | null>(null);
  const [studentAnswer, setStudentAnswer] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [usage, setUsage] = useState<Usage | null>(null);

  async function explain() {
    setOpen(true);
    if (explanation || loading) return;
    setLoading(true);
    setError("");
    try {
      const data = await requestAi<{ explanation: string; databaseAnswer: { letter: string; text: string; questionType: "MCQ" | "FBQ" | "TF" }; studentAnswer: string | null; usage: Usage }>("/api/ai/explain", { attemptId, questionId });
      setExplanation(data.explanation);
      setDatabaseAnswer(data.databaseAnswer);
      setStudentAnswer(data.studentAnswer);
      setUsage(data.usage);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load an AI explanation.");
    } finally {
      setLoading(false);
    }
  }

  return <div className="ai-explain">
    <button className="ai-quiet-button" type="button" aria-expanded={open} onClick={() => open ? setOpen(false) : void explain()}>
      ✦ {explanation ? "AI explanation" : "Explain with AI"}
    </button>
    {open && <div className="ai-inline-panel" role="status">
      {loading ? <p>Preparing an explanation from your saved answer…</p> : error ? <p className="ai-error">{error}</p> : <><div className="ai-answer-source"><strong>Database answer: {databaseAnswer?.questionType !== "FBQ" ? `${databaseAnswer?.letter}. ` : ""}{databaseAnswer?.text}</strong><span>Your answer: {studentAnswer ?? "Unanswered"}</span></div><div className="ai-review-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ blockquote: ({ children }) => <blockquote className="ai-review-citation">{children}</blockquote>, table: ({ children }) => <div className="ai-markdown-table-wrap"><table>{children}</table></div> }}>{explanation}</ReactMarkdown></div>{usage && <small>{usage.remaining} AI requests remaining today</small>}</>}
    </div>}
  </div>;
}

type SavedReview = {
  attempt: { id: string };
  answers: {
    answer: { id: string; questionId: string; selectedAnswer: string | null; correctAnswer: string; questionType?: "MCQ" | "FBQ" | "TF" };
    question: { id: string; question: string; questionType?: "MCQ" | "FBQ" | "TF"; optionA: string | null; optionB: string | null; optionC: string | null; optionD: string | null; explanation?: string | null };
  }[];
};

export function MockQuestionReview({ attemptId }: { attemptId: string }) {
  const [data, setData] = useState<SavedReview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (attemptId === "demo") return;
    const controller = new AbortController();
    fetch(`/api/mock/${encodeURIComponent(attemptId)}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json().catch(() => ({})) as SavedReview & { error?: string };
        if (!response.ok) throw new Error(result.error || "Could not load saved questions.");
        return result;
      })
      .then(setData)
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Could not load saved questions.");
      });
    return () => controller.abort();
  }, [attemptId]);

  if (attemptId === "demo") return <p className="ai-error" role="status">AI explanations are available for saved mock attempts only.</p>;
  if (error) return <p className="ai-error" role="status">{error}</p>;
  if (!data) return <p className="ai-loading" role="status">Loading saved questions…</p>;

  return <div className="review-list">{data.answers.map(({ answer, question }, index) => {
    const questionType = answer.questionType ?? question.questionType ?? "MCQ";
    const options = { A: question.optionA, B: question.optionB, C: question.optionC, D: question.optionD };
    const selectedText = questionType === "FBQ"
      ? answer.selectedAnswer ? options[answer.selectedAnswer as keyof typeof options] ?? answer.selectedAnswer : null
      : answer.selectedAnswer ? options[answer.selectedAnswer as keyof typeof options] : null;
    const correctText = questionType === "FBQ"
      ? options[answer.correctAnswer as keyof typeof options] ?? answer.correctAnswer
      : options[answer.correctAnswer as keyof typeof options];
    const isCorrect = questionType === "FBQ"
      ? Boolean(selectedText?.trim()) && selectedText?.trim().toLowerCase() === correctText?.trim().toLowerCase()
      : answer.selectedAnswer === answer.correctAnswer;
    return <article className={`review-card ${isCorrect ? "is-correct" : "is-wrong"}`} key={answer.id}>
      <div className="review-card-top"><span>QUESTION {String(index + 1).padStart(2, "0")} · {questionType}</span><strong>{isCorrect ? "Correct" : "Review this"}</strong></div>
      <h2>{question.question}</h2>
      {questionType !== "FBQ" && <div className="ai-question-options">{Object.entries(options).filter(([, text]) => text).map(([letter, text]) => <p key={letter}><strong>{letter}.</strong> {text}</p>)}</div>}
      <div className="review-answers"><div><small>Your answer</small><strong className={isCorrect ? "answer-good" : "answer-bad"}>{questionType !== "FBQ" && answer.selectedAnswer ? `${answer.selectedAnswer}. ` : ""}{selectedText ?? "Unanswered"}</strong></div><div><small>Correct answer · database</small><strong className="answer-good">{questionType !== "FBQ" ? `${answer.correctAnswer}. ` : ""}{correctText}</strong></div></div>
      {question.explanation && <div className="review-explanation"><span className="icon">✎</span><div><small>Explanation</small><p>{question.explanation}</p></div></div>}
      <AiExplainButton attemptId={attemptId} questionId={answer.questionId}/>
    </article>;
  })}</div>;
}

export function AiStudyAssistant({
  courses = [],
  initialCourseId = "",
  coursesLoading = false,
  coursesError = "",
}: {
  courses?: AiCourse[];
  initialCourseId?: string;
  coursesLoading?: boolean;
  coursesError?: string;
}) {
  const [courseId, setCourseId] = useState(initialCourseId);
  const [courseSearch, setCourseSearch] = useState("");
  const [coursePickerOpen, setCoursePickerOpen] = useState(false);
  const [highlightedCourseIndex, setHighlightedCourseIndex] = useState(0);
  const [activeChatCourseCodes, setActiveChatCourseCodes] = useState<string[]>([]);
  const [chatCoursesError, setChatCoursesError] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [imageForContext, setImageForContext] = useState<ChatImage | null>(null);
  const [attachedImageName, setAttachedImageName] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(() => Boolean(initialCourseId && courses.some((course) => course.id === initialCourseId)));
  const [error, setError] = useState("");
  const [replyError, setReplyError] = useState("");
  const [retryPayload, setRetryPayload] = useState<{ messages: Message[]; image: ChatImage | null } | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [showLatest, setShowLatest] = useState(false);
  const [copiedMessageIndex, setCopiedMessageIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);
  const courseHistoryRequestRef = useRef<Promise<Message[]> | null>(null);
  const coursePickerRef = useRef<HTMLDivElement>(null);
  const courseSearchRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const isAtLatestRef = useRef(true);
  const copyTimerRef = useRef<number | null>(null);
  const selectedCourse = courses.find((course) => course.id === courseId);
  const selectedCourseCode = selectedCourse?.code ?? "";
  const savedCourses = useMemo(() => courses.filter((course) => course.favorite), [courses]);
  const matchingCourses = useMemo(() => {
    const query = courseSearch.trim().toLowerCase();
    return query
      ? courses.filter((course) => `${course.code} ${course.title}`.toLowerCase().includes(query))
      : savedCourses;
  }, [courseSearch, courses, savedCourses]);
  const pickerCourses = matchingCourses;

  useEffect(() => {
    function closePickerOutside(event: PointerEvent) {
      if (event.target instanceof Node && !coursePickerRef.current?.contains(event.target)) {
        setCoursePickerOpen(false);
      }
    }
    document.addEventListener("pointerdown", closePickerOutside);
    return () => document.removeEventListener("pointerdown", closePickerOutside);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/study-assistant", { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as { courseCodes?: string[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load active Study Assistant chats.");
        if (!Array.isArray(data.courseCodes) || !data.courseCodes.every((code) => typeof code === "string")) {
          throw new Error("The active Study Assistant chat list was invalid.");
        }
        return data.courseCodes;
      })
      .then((courseCodes) => {
        if (!controller.signal.aborted) setActiveChatCourseCodes(courseCodes);
      })
      .catch((chatListError: unknown) => {
        if (!controller.signal.aborted) setChatCoursesError(chatListError instanceof Error ? chatListError.message : "Could not load active chats.");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (coursePickerOpen) courseSearchRef.current?.focus();
  }, [coursePickerOpen]);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    const log = chatLogRef.current;
    if (!log) return;
    if (isAtLatestRef.current) {
      log.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
      setShowLatest(false);
    } else {
      setShowLatest(true);
    }
  }, [messages, loading]);

  useEffect(() => {
    const textarea = composerRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 5 * 24)}px`;
  }, [input]);

  useEffect(() => {
    if (!selectedCourseCode) return;

    const controller = new AbortController();
    const historyRequest = fetch(`/api/study-assistant/${encodeURIComponent(selectedCourseCode)}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as { messages?: Message[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Could not load this course's chat history.");
        if (!Array.isArray(data.messages)) throw new Error("The saved chat history response was invalid.");
        return data.messages;
      });
    courseHistoryRequestRef.current = historyRequest;
    historyRequest
      .then((savedMessages) => {
        if (!controller.signal.aborted) setMessages(savedMessages);
      })
      .catch((historyError: unknown) => {
        if (!controller.signal.aborted) {
          setError(historyError instanceof Error ? historyError.message : "Could not load this course's chat history.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });

    return () => {
      controller.abort();
      if (courseHistoryRequestRef.current === historyRequest) courseHistoryRequestRef.current = null;
    };
  }, [selectedCourseCode]);

  async function addImage(file: File) {
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowedTypes.includes(file.type)) {
      setError("Choose a JPEG, PNG, WebP, or GIF image.");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError("Images must be 3 MB or smaller.");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the image."));
      reader.onerror = () => reject(new Error("Could not read the image."));
      reader.readAsDataURL(file);
    });
    const separator = dataUrl.indexOf(",");
    if (separator < 0) throw new Error("Could not read the image.");
    setImageForContext({ mimeType: file.type, data: dataUrl.slice(separator + 1) });
    setAttachedImageName(file.name || "Pasted image");
    setError("");
  }

  async function requestTutorReply(chatMessages: Message[], attachedImage: ChatImage | null) {
    const course = selectedCourse;
    if (!course) return;
    const data = await requestAi<{ reply: string; usage: Usage }>("/api/ai/chat", {
      courseId,
      messages: chatMessages.slice(-20).map(({ role, content }) => ({ role, content })),
      ...(attachedImage ? { image: attachedImage } : {}),
    });
    const assistantMessage: Message = { role: "assistant", content: data.reply, createdAt: new Date().toISOString() };
    setMessages([...chatMessages, assistantMessage]);
    setRemaining(data.usage.remaining);
    try {
      const saveResponse = await fetch(`/api/study-assistant/${encodeURIComponent(course.code)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userMessage: chatMessages[chatMessages.length - 1].content, assistantMessage: data.reply }),
      });
      const saved = await saveResponse.json().catch(() => ({})) as { error?: string };
      if (!saveResponse.ok) throw new Error(saved.error || "Could not save this exchange.");
      setActiveChatCourseCodes((current) => current.some((code) => code.toUpperCase() === course.code.toUpperCase())
        ? current
        : [...current, course.code]);
    } catch (saveError) {
      setError(`Your tutor replied, but this exchange could not be saved: ${saveError instanceof Error ? saveError.message : "Please try again."}`);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const content = input.trim();
    if ((!content && !imageForContext) || !selectedCourse || loading) return;
    let nextMessages = [...messages, { role: "user" as const, content: content || "Please describe this image.", createdAt: new Date().toISOString(), ...(imageForContext ? { image: imageForContext } : {}) }];
    setLoading(true);
    setError("");
    setReplyError("");
    setRetryPayload(null);
    try {
      const historyRequest = historyLoading ? courseHistoryRequestRef.current : null;
      const historyMessages = historyRequest ? await historyRequest.catch(() => messages) : messages;
      nextMessages = [...historyMessages, nextMessages[nextMessages.length - 1]];
      setMessages(nextMessages);
      setInput("");
      await requestTutorReply(nextMessages, imageForContext);
    } catch (requestError) {
      setRetryPayload({ messages: nextMessages, image: imageForContext });
      setReplyError(requestError instanceof Error ? requestError.message : "The tutor could not respond.");
    } finally {
      setLoading(false);
    }
  }

  function handleChatKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    const touchInput = window.matchMedia("(pointer: coarse)").matches;
    if (event.key === "Enter" && !event.shiftKey && !touchInput) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  async function retryLastReply() {
    if (!retryPayload || loading || !selectedCourse) return;
    setLoading(true);
    setReplyError("");
    try {
      await requestTutorReply(retryPayload.messages, retryPayload.image);
      setRetryPayload(null);
    } catch (requestError) {
      setReplyError(requestError instanceof Error ? requestError.message : "The tutor could not respond.");
    } finally {
      setLoading(false);
    }
  }

  async function clearChat() {
    if (!selectedCourse || !messages.length || loading || historyLoading) return;
    if (!window.confirm("Clear chat for this course?")) return;
    setError("");
    setReplyError("");
    setRetryPayload(null);
    try {
      const response = await fetch(`/api/study-assistant/${encodeURIComponent(selectedCourse.code)}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not clear this course's chat.");
      setMessages([]);
      setImageForContext(null);
      setAttachedImageName("");
      setActiveChatCourseCodes((current) => current.filter((code) => code.toUpperCase() !== selectedCourse.code.toUpperCase()));
    } catch (clearError) {
      setError(clearError instanceof Error ? clearError.message : "Could not clear this course's chat.");
    }
  }

  function selectCourse(course: AiCourse) {
    if (course.id !== courseId) {
      setCourseId(course.id);
      setMessages([]);
      setHistoryLoading(true);
      setImageForContext(null);
      setAttachedImageName("");
      setError("");
      setReplyError("");
      setRetryPayload(null);
      isAtLatestRef.current = true;
    }
    setCourseSearch("");
    setCoursePickerOpen(false);
  }

  async function copyMessage(text: string, index: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageIndex(index);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedMessageIndex(null), 1600);
    } catch {
      setError("Could not copy this message.");
    }
  }

  function chooseSuggestion(suggestion: string) {
    setInput(suggestion);
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  function renderCourseOption(course: AiCourse, index: number) {
    const hasActiveChat = activeChatCourseCodes.some((code) => code.toUpperCase() === course.code.toUpperCase());
    return <button
      type="button"
      role="option"
      id={`ai-course-option-${course.id}`}
      aria-selected={course.id === courseId}
      className={`ai-course-option ${course.id === courseId ? "selected" : ""}${index === highlightedCourseIndex ? " highlighted" : ""}`}
      key={course.id}
      onMouseEnter={() => setHighlightedCourseIndex(index)}
      onClick={() => selectCourse(course)}
    >
      <span className="ai-course-option-icon">{course.code.slice(0, 1)}</span>
      <span className="ai-course-option-details"><strong>{course.code}</strong><small>{course.title}</small></span>
      {hasActiveChat && <span className="ai-active-chat-badge">Resume chat</span>}
      {course.id === courseId && <span className="ai-course-selected-mark" aria-hidden="true">✓</span>}
    </button>;
  }

  return <section className="ai-tool-page ai-study-assistant">
    <header className="ai-study-heading">
      <div className="eyebrow">STUDY ASSISTANT</div>
      <h1>Ask your study tutor.</h1>
      <p>Answers use stored course notes when available, and the tutor tells you when it is using general background.</p>
    </header>
    <div ref={coursePickerRef} className={`ai-course-picker ai-study-course-picker${coursePickerOpen ? " picker-open" : ""}`} aria-busy={coursesLoading} onBlur={(event) => {
      const nextTarget = event.relatedTarget;
      if (nextTarget instanceof Node && !event.currentTarget.contains(nextTarget)) setCoursePickerOpen(false);
    }}>
      {selectedCourse && !coursePickerOpen
        ? <button type="button" className="ai-selected-course" onClick={() => {
            setCourseSearch("");
            setCoursePickerOpen(true);
          }} disabled={loading || historyLoading} aria-label={`Change course, currently ${selectedCourse.code} ${selectedCourse.title}`}>
            <span className="ai-selected-course-tile">{selectedCourse.code.slice(0, 1)}</span>
            <span className="ai-selected-course-details"><strong>{selectedCourse.code}</strong><span>{selectedCourse.title}</span></span>
            <span className="ai-course-change">Change <ChevronRight size={15} aria-hidden="true" /></span>
          </button>
        : <>
          <div className="ai-course-search-wrap">
            <Search className="ai-course-search-icon" size={16} aria-hidden="true" />
            <input
              ref={courseSearchRef}
              id="ai-course-search"
              type="search"
              role="combobox"
              aria-label="Search courses"
              aria-autocomplete="list"
              aria-controls="ai-course-options"
              aria-expanded={coursePickerOpen}
              aria-activedescendant={coursePickerOpen && pickerCourses[highlightedCourseIndex]
                ? `ai-course-option-${pickerCourses[highlightedCourseIndex].id}`
                : undefined}
              value={courseSearch}
              placeholder={coursesLoading ? "Loading courses..." : coursesError ? "Courses unavailable" : "Search course (e.g. BFN203)"}
              disabled={loading || historyLoading || coursesLoading || Boolean(coursesError)}
              onFocus={() => {
                setHighlightedCourseIndex(0);
                setCoursePickerOpen(true);
              }}
              onChange={(event) => {
                setCourseSearch(event.target.value);
                setHighlightedCourseIndex(0);
                setCoursePickerOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setCoursePickerOpen(false);
                  return;
                }
                if (event.key === "ArrowDown" && coursePickerOpen && pickerCourses.length) {
                  event.preventDefault();
                  setHighlightedCourseIndex((index) => (index + 1) % pickerCourses.length);
                }
                if (event.key === "ArrowUp" && coursePickerOpen && pickerCourses.length) {
                  event.preventDefault();
                  setHighlightedCourseIndex((index) => (index - 1 + pickerCourses.length) % pickerCourses.length);
                }
                if (event.key === "Enter" && coursePickerOpen && pickerCourses[highlightedCourseIndex]) {
                  event.preventDefault();
                  selectCourse(pickerCourses[highlightedCourseIndex]);
                }
              }}
              autoComplete="off"
            />
            {courseSearch && <button
              type="button"
              className="ai-course-search-clear"
              aria-label="Clear course search"
              title="Clear search"
              disabled={loading || historyLoading}
              onClick={() => {
                setCourseSearch("");
                setHighlightedCourseIndex(0);
                setCoursePickerOpen(true);
                courseSearchRef.current?.focus();
              }}
            ><X size={15} aria-hidden="true" /></button>}
            <button
              type="button"
              className={`ai-course-chevron${coursePickerOpen ? " open" : ""}`}
              aria-label={coursePickerOpen ? "Close course list" : "Open course list"}
              aria-expanded={coursePickerOpen}
              disabled={loading || historyLoading || coursesLoading || Boolean(coursesError)}
              onClick={() => {
                if (coursePickerOpen) {
                  setCoursePickerOpen(false);
                } else {
                  setHighlightedCourseIndex(0);
                  setCoursePickerOpen(true);
                  courseSearchRef.current?.focus();
                }
              }}
            ><ChevronDown size={17} aria-hidden="true" /></button>
          </div>
          {coursePickerOpen && <div
            id="ai-course-options"
            className="ai-course-options"
            role="listbox"
            aria-label={courseSearch.trim() ? "Matching courses" : "Saved courses"}
          >
            {!courseSearch.trim() && savedCourses.length > 0 && <h3 className="ai-course-group-heading">Saved courses</h3>}
            {pickerCourses.length
              ? pickerCourses.map(renderCourseOption)
              : <p className="ai-course-search-empty">
                  {coursesError || (courseSearch.trim() ? "No matching courses" : courses.length ? "No saved courses" : "No courses are available.")}
                </p>}
          </div>}
        </>}
      {coursesLoading && <p className="ai-course-load-status" role="status">Loading courses...</p>}
      {coursesError && <p className="ai-course-load-status error" role="alert">{coursesError}</p>}
    </div>
    <section className="ai-chat-panel" aria-label="Study assistant chat">
      <div className="ai-chat-toolbar">
        <span className="ai-chat-course-label">{selectedCourse ? `${selectedCourse.code} · ${selectedCourse.title}` : "Course chat"}</span>
        <button type="button" className="ai-chat-clear" onClick={() => void clearChat()} disabled={!messages.length || loading || historyLoading} aria-label="Clear chat" title="Clear chat">
          <Trash2 size={16} aria-hidden="true" /><span>Clear chat</span>
        </button>
      </div>
      <div ref={chatLogRef} className="ai-chat-log" aria-live="polite" onScroll={(event) => {
        const log = event.currentTarget;
        const atLatest = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
        isAtLatestRef.current = atLatest;
        setShowLatest(!atLatest && (messages.length > 0 || loading));
      }}>
        {historyLoading && <p className="ai-chat-empty" role="status">Loading your saved chat…</p>}
        {!historyLoading && messages.length === 0 && (selectedCourse
          ? <div className="ai-chat-empty-state">
              <span className="ai-empty-sparkle"><Sparkles size={24} aria-hidden="true" /></span>
              <h2>Ask anything about this course</h2>
              <p>Your chat history is saved for {selectedCourse.code}.</p>
              <div className="ai-chat-suggestions">
                {["Summarise this course", "Explain a key concept", "Quiz me on a topic"].map((suggestion) => <button type="button" key={suggestion} onClick={() => chooseSuggestion(suggestion)}>{suggestion}</button>)}
              </div>
            </div>
          : <p className="ai-chat-empty">Choose a course to start your study chat.</p>)}
        {messages.map((message, index) => {
          const isGroupStart = index === 0 || messages[index - 1].role !== message.role;
          const isGroupEnd = index === messages.length - 1 || messages[index + 1].role !== message.role;
          const time = message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          return <div className={`ai-chat-row ${message.role}${isGroupStart ? " group-start" : ""}`} key={`${message.role}-${index}`}>
            {message.role === "assistant" && isGroupStart && <span className="ai-tutor-avatar"><Sparkles size={15} aria-hidden="true" /></span>}
            {message.role === "user" && isGroupStart && <span className="ai-chat-avatar-spacer" aria-hidden="true" />}
            <div className="ai-chat-message-wrap">
              <article className={`ai-chat-message ${message.role}`}>
                {message.image && <Image className="ai-chat-image" src={`data:${message.image.mimeType};base64,${message.image.data}`} alt="Image attached to the question" width={360} height={240} unoptimized />}
                <div className="ai-chat-markdown">
                  {message.role === "assistant"
                    ? <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
                        table: ({ children }) => <div className="ai-markdown-table-wrap"><table>{children}</table></div>,
                        a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
                        code: ({ children, className }) => className
                          ? <code className={`ai-code-block ${className}`}>{children}</code>
                          : <code className="ai-inline-code">{children}</code>,
                      }}>{message.content}</ReactMarkdown>
                    : <p>{message.content}</p>}
                </div>
              </article>
              {message.role === "assistant" && <div className="ai-chat-message-tools">
                <button type="button" className="ai-chat-copy" onClick={() => void copyMessage(message.content, index)} aria-label={copiedMessageIndex === index ? "Copied" : "Copy message"}>
                  {copiedMessageIndex === index ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  {copiedMessageIndex === index ? "Copied" : "Copy"}
                </button>
              </div>}
              {isGroupEnd && time && <time className="ai-chat-time">{time}</time>}
            </div>
          </div>;
        })}
        {loading && <div className="ai-chat-row assistant group-start"><span className="ai-tutor-avatar"><Sparkles size={15} aria-hidden="true" /></span><div className="ai-chat-message ai-typing-message" role="status" aria-label="Study tutor is typing"><div className="ai-typing-indicator" aria-hidden="true"><span /><span /><span /></div></div></div>}
        {replyError && retryPayload && <div className="ai-chat-row assistant group-start">
          <span className="ai-tutor-avatar"><Sparkles size={15} aria-hidden="true" /></span>
          <div className="ai-chat-message ai-chat-retry-message" role="alert"><p>Couldn&apos;t get a reply. Try again.</p><button type="button" onClick={() => void retryLastReply()} disabled={loading}><RefreshCw size={13} aria-hidden="true" /> Retry</button></div>
        </div>}
      </div>
      {showLatest && <button type="button" className="ai-chat-latest" onClick={() => {
        const log = chatLogRef.current;
        if (!log) return;
        isAtLatestRef.current = true;
        log.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
        setShowLatest(false);
      }}>Latest <ArrowDown size={13} aria-hidden="true" /></button>}
      {(error || chatCoursesError) && <p className="ai-study-error" role="alert">{error || chatCoursesError}</p>}
      {remaining !== null && <small className="ai-usage-note">{remaining} AI requests remaining today</small>}
      <form className="ai-chat-form" onSubmit={send} onPaste={(event) => {
        const image = Array.from(event.clipboardData.items).find((item) => item.type.startsWith("image/"));
        if (image) {
          event.preventDefault();
          const file = image.getAsFile();
          if (file) void addImage(file).catch((imageError: unknown) => setError(imageError instanceof Error ? imageError.message : "Could not read the image."));
        }
      }}>
        <input ref={fileInputRef} className="ai-chat-file-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={!selectedCourse || loading} onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void addImage(file).catch((imageError: unknown) => setError(imageError instanceof Error ? imageError.message : "Could not read the image."));
          event.currentTarget.value = "";
        }} />
        <div className="ai-composer-box">
          {imageForContext && <div className="ai-composer-image-chip">
            <Image className="ai-composer-image-thumb" src={`data:${imageForContext.mimeType};base64,${imageForContext.data}`} alt="" width={28} height={28} unoptimized />
            <span>{attachedImageName || "Pasted image"}</span>
            <button type="button" onClick={() => {
              setImageForContext(null);
              setAttachedImageName("");
            }} disabled={loading} aria-label="Remove attached image"><X size={14} aria-hidden="true" /></button>
          </div>}
          <textarea ref={composerRef} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={handleChatKeyDown} maxLength={3000} placeholder={selectedCourse ? `Ask a question about ${selectedCourse.code}...` : "Choose a course first"} disabled={!selectedCourse || loading} rows={1} />
          <div className="ai-composer-actions">
            <button className="ai-chat-attach" type="button" onClick={() => fileInputRef.current?.click()} disabled={!selectedCourse || loading} aria-label="Attach image" title="Attach image"><ImagePlus size={19} aria-hidden="true" /></button>
            <button className="ai-chat-send" type="submit" disabled={!selectedCourse || loading || (!input.trim() && !imageForContext)} aria-label="Send" title="Send">
              {loading ? <RefreshCw size={17} className="ai-send-spinner" aria-hidden="true" /> : <ArrowUp size={20} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </form>
    </section>
  </section>;
}

type PerformanceCourse = {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  mockAverage: number | null;
  aiPracticeAverage: number | null;
  mockAttempts: number;
  aiPracticeAttempts: number;
  mockBest: number | null;
  aiPracticeBest: number | null;
  recentMockScores: number[];
  recentAiPracticeScores: number[];
  unitsRead: number;
  totalUnits: number;
  modulesRead: number;
  totalModules: number;
  unitPercent: number;
  status: "Strong" | "Needs Attention" | "Critical";
};

type PerformanceData = {
  overallScore: number | null;
  averageMockScore: number | null;
  averageAiPracticeScore: number | null;
  totalMockAttempts: number;
  totalAiPracticeAttempts: number;
  unitsRead: number;
  totalUnits: number;
  coursesAnalyzed: number;
  courseBreakdown: PerformanceCourse[];
};

type PerformanceFocusArea = {
  courseCode: string;
  topic: string;
  reason: string;
  priority: "High" | "Medium" | "Low";
  courseId: string;
  unitId: string | null;
  moduleId: string | null;
  unitTitle: string | null;
};

type PerformanceAnalysisCourse = {
  courseCode: string;
  courseTitle: string;
  mockAverage: number | null;
  aiPracticeAverage: number | null;
  unitsRead: string;
  status: "Strong" | "Needs Attention" | "Critical";
};

type PerformanceAnalysis = {
  overallScore: number | null;
  readinessLabel: string;
  executiveSummary: string;
  courseBreakdown: PerformanceAnalysisCourse[];
  focusAreas: PerformanceFocusArea[];
  keyThingsToRemember: { courseCode: string; concept: string; memoryHook: string }[];
  actionPlan: string[];
};

function PerformanceProgress({ value }: { value: number }) {
  const percent = Math.max(0, Math.min(100, value));
  return <div className="performance-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
    <span style={{ width: `${percent}%` }} />
  </div>;
}

function PerformanceScore({ value }: { value: number | null }) {
  return <>{value === null ? "—" : `${value}%`}</>;
}

function PerformanceTrend({ scores }: { scores: number[] }) {
  if (!scores.length) return <span className="performance-trend-empty">No submitted attempts yet</span>;
  return <div className="performance-trend" role="img" aria-label={`Recent scores: ${scores.join(", ")} percent`}>
    {scores.slice(-5).map((score, index) => <span key={`${index}-${score}`} style={{ height: `${Math.max(8, Math.min(100, score))}%` }} />)}
  </div>;
}

export function PerformanceDashboard({
  onPracticeTopic,
  onReadUnit,
}: {
  onPracticeTopic: (courseId: string, topic: string) => void;
  onReadUnit: (courseId: string, moduleId: string, unitId: string) => void;
}) {
  const [data, setData] = useState<PerformanceData | null>(null);
  const [analysis, setAnalysis] = useState<PerformanceAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);

  const analyze = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/ai/performance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({})) as {
        data?: PerformanceData;
        analysis?: PerformanceAnalysis;
        usage?: Usage | null;
        error?: string;
      };
      if (result.data) setData(result.data);
      if (!response.ok) throw new Error(result.error || "Could not analyze your performance.");
      if (!result.analysis || !result.data) throw new Error("The performance analysis response was incomplete. Please refresh and try again.");
      setAnalysis(result.analysis);
      setRemaining(result.usage?.remaining ?? null);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not analyze your performance.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void analyze(), 0);
    return () => window.clearTimeout(timer);
  }, [analyze]);

  return <section className="ai-tool-page performance-page">
    <div className="ai-tool-heading performance-heading">
      <div>
        <div className="eyebrow">YOUR STUDY DATA</div>
        <h1>Performance Analysis</h1>
        <p>Comprehensive insights across your past-question mocks, AI practice sessions, and reading progress for your last 10 courses.</p>
      </div>
      <button className="performance-refresh" type="button" onClick={() => void analyze()} disabled={loading}>
        <RefreshCw size={15} aria-hidden="true" className={loading ? "performance-spinning" : ""} />
        {loading ? "Refreshing…" : "Refresh Analysis"}
      </button>
    </div>
    {error && <p className="ai-error performance-error" role="alert">{error}</p>}
    {loading && !data && <div className="performance-loading" role="status"><span className="loader" /> Gathering your recent study data…</div>}
    {!loading && !data && <div className="empty-state"><h3>Performance data is unavailable</h3><p>Refresh the analysis to try again.</p></div>}
    {data && <>
      <section className="performance-summary-grid" aria-label="Performance summary">
        <article className="performance-stat-card performance-overall-card">
          <div className="performance-stat-label"><TrendingUp size={16} aria-hidden="true" /> Combined average</div>
          <strong className="performance-stat-value"><PerformanceScore value={data.overallScore} /></strong>
          <PerformanceProgress value={data.overallScore ?? 0} />
          <small>{analysis?.readinessLabel ?? "AI readiness analysis unavailable"}</small>
        </article>
        <article className="performance-stat-card">
          <div className="performance-stat-label"><ClipboardCheck size={16} aria-hidden="true" /> Mocks vs. AI practice</div>
          <div className="performance-comparison">
            <span><strong><PerformanceScore value={data.averageMockScore} /></strong><small>Standard mocks</small></span>
            <span><strong><PerformanceScore value={data.averageAiPracticeScore} /></strong><small>AI practice</small></span>
          </div>
          <small>{data.totalMockAttempts} mock · {data.totalAiPracticeAttempts} AI practice attempts</small>
        </article>
        <article className="performance-stat-card">
          <div className="performance-stat-label"><BookOpen size={16} aria-hidden="true" /> Reading coverage</div>
          <strong className="performance-stat-value">{data.unitsRead}<span className="performance-stat-denominator"> / {data.totalUnits}</span></strong>
          <PerformanceProgress value={data.totalUnits ? (data.unitsRead / data.totalUnits) * 100 : 0} />
          <small>Units read across analyzed courses</small>
        </article>
        <article className="performance-stat-card">
          <div className="performance-stat-label"><Sparkles size={16} aria-hidden="true" /> Active courses analyzed</div>
          <strong className="performance-stat-value">{data.coursesAnalyzed}<span className="performance-stat-denominator"> / 10</span></strong>
          <small>Most recently interacted courses</small>
        </article>
      </section>

      <section className="performance-summary-card">
        <div className="performance-summary-icon"><Sparkles size={17} aria-hidden="true" /></div>
        <div>
          <h2>Executive summary</h2>
          <p>{analysis?.executiveSummary ?? "Your saved performance and reading metrics are shown below. The AI summary could not be generated; refresh to try again."}</p>
        </div>
      </section>

      <section className="performance-section">
        <div className="performance-section-heading">
          <div><h2>Course-by-course performance</h2><p>Mock results, AI practice, and unit reading coverage.</p></div>
        </div>
        {!data.courseBreakdown.length
          ? <div className="performance-empty-card"><h3>No recent courses to analyze</h3><p>Visit a course, read a unit, or complete a mock to start building your performance history.</p></div>
          : <div className="performance-course-grid">{data.courseBreakdown.map((course) => <article className="performance-course-card" key={course.courseId}>
            <div className="performance-course-header">
              <div><span className="performance-course-code">{course.courseCode}</span><h3>{course.courseTitle}</h3></div>
              <span className={`performance-status performance-status-${course.status.toLowerCase().replace(/\s+/g, "-")}`}>{course.status}</span>
            </div>
            <div className="performance-course-metrics">
              <div className="performance-course-metric">
                <div><span>Standard mocks</span><strong><PerformanceScore value={course.mockAverage} /></strong></div>
                <PerformanceProgress value={course.mockAverage ?? 0} />
                <small>{course.mockAttempts} attempt{course.mockAttempts === 1 ? "" : "s"} · best <PerformanceScore value={course.mockBest} /></small>
                <PerformanceTrend scores={course.recentMockScores} />
              </div>
              <div className="performance-course-metric">
                <div><span>AI practice</span><strong><PerformanceScore value={course.aiPracticeAverage} /></strong></div>
                <PerformanceProgress value={course.aiPracticeAverage ?? 0} />
                <small>{course.aiPracticeAttempts} session{course.aiPracticeAttempts === 1 ? "" : "s"} · best <PerformanceScore value={course.aiPracticeBest} /></small>
                <PerformanceTrend scores={course.recentAiPracticeScores} />
              </div>
              <div className="performance-course-metric">
                <div><span>Units read</span><strong>{course.unitsRead} / {course.totalUnits}</strong></div>
                <PerformanceProgress value={course.unitPercent} />
                <small>{course.modulesRead} / {course.totalModules} modules visited</small>
              </div>
            </div>
          </article>)}</div>}
      </section>

      {analysis ? <section className="performance-section">
        <div className="performance-section-heading"><div><h2>Areas to concentrate more on</h2><p>Prioritized from your recent scores, missed questions, and reading gaps.</p></div></div>
        {analysis.focusAreas.length
          ? <div className="performance-focus-grid">{analysis.focusAreas.map((focus, index) => {
            const unitId = focus.unitId;
            const moduleId = focus.moduleId;
            return <article className={`performance-focus-card performance-focus-${focus.priority.toLowerCase()}`} key={`${focus.courseCode}-${focus.topic}-${index}`}>
              <div className="performance-focus-top"><span>{focus.courseCode}</span><span>{focus.priority} priority</span></div>
              <h3>{focus.topic}</h3><p>{focus.reason}</p>
              <div className="performance-shortcuts">
                <button type="button" onClick={() => onPracticeTopic(focus.courseId, focus.topic)}>Practice Topic <ArrowRight size={14} aria-hidden="true" /></button>
                {unitId && moduleId && <button type="button" onClick={() => onReadUnit(focus.courseId, moduleId, unitId)}>Read {focus.unitTitle ? `“${focus.unitTitle}”` : "Unit"} <ArrowRight size={14} aria-hidden="true" /></button>}
              </div>
            </article>;
          })}</div>
          : <div className="performance-empty-card"><h3>No urgent focus areas identified</h3><p>Keep alternating between reading and practice to maintain your progress.</p></div>}
      </section> : <section className="performance-section">
        <div className="performance-section-heading"><div><h2>Areas to concentrate more on</h2><p>AI focus recommendations are unavailable until analysis succeeds.</p></div></div>
        <div className="performance-empty-card"><h3>Could not generate focus areas</h3><p>Your performance data is still available above. Refresh the analysis to try again.</p></div>
      </section>}

      {analysis ? <section className="performance-section">
        <div className="performance-section-heading"><div><h2>Key things to remember</h2><p>High-yield reminders for concepts appearing in your recent study.</p></div></div>
        {analysis.keyThingsToRemember.length
          ? <div className="performance-memory-grid">{analysis.keyThingsToRemember.map((item, index) => <article className="performance-memory-card" key={`${item.courseCode}-${item.concept}-${index}`}>
            <span>{item.courseCode}</span><h3>{item.concept}</h3><p>{item.memoryHook}</p>
          </article>)}</div>
          : <div className="performance-empty-card"><h3>Your revision reminders will appear here</h3><p>Complete more practice sessions to get concise, relevant memory hooks.</p></div>}
      </section> : <section className="performance-section">
        <div className="performance-section-heading"><div><h2>Key things to remember</h2><p>Memory cards are based on your AI analysis.</p></div></div>
        <div className="performance-empty-card"><h3>Memory cards are unavailable</h3><p>Refresh the analysis to generate study reminders from your recent results.</p></div>
      </section>}

      {analysis ? <section className="performance-section performance-plan-section">
        <div className="performance-section-heading"><div><h2>Recommended next steps</h2><p>A practical plan based on your latest activity.</p></div></div>
        <ol className="performance-action-plan">{analysis.actionPlan.map((step, index) => <li key={`${index}-${step}`}><span>{String(index + 1).padStart(2, "0")}</span><p>{step}</p></li>)}</ol>
        {remaining !== null && <small className="ai-usage-note">{remaining} AI requests remaining today</small>}
        <button className="performance-refresh performance-refresh-bottom" type="button" onClick={() => void analyze()} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" className={loading ? "performance-spinning" : ""} />
          {loading ? "Refreshing…" : "Refresh Analysis"}
        </button>
      </section> : <section className="performance-section performance-plan-section">
        <div className="performance-section-heading"><div><h2>Recommended next steps</h2><p>Refresh when AI recommendations are available.</p></div></div>
        <button className="performance-refresh" type="button" onClick={() => void analyze()} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" className={loading ? "performance-spinning" : ""} />
          {loading ? "Refreshing…" : "Refresh Analysis"}
        </button>
      </section>}
      <p className="performance-readonly-note">This analysis uses your saved study activity and does not change mock scores or account records.</p>
    </>}
  </section>;
}

export function AiPracticePanel({
  courses,
  initialCourseId = "",
  initialTopic = "",
  onSubmitted,
  onOpenReview,
}: {
  courses: AiCourse[];
  initialCourseId?: string;
  initialTopic?: string;
  onSubmitted: (attemptId: string, result: { totalQuestions: number; correctAnswers: number; unanswered: number; percentage: number; timeUsed: number }, courseId: string) => void;
  onOpenReview: () => void;
}) {
  const [courseId, setCourseId] = useState(initialCourseId);
  const [topic, setTopic] = useState(initialTopic);
  const [count, setCount] = useState("10");
  const [questionType, setQuestionType] = useState<"MCQ" | "FBQ" | "MIXED">("MIXED");
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [attemptId, setAttemptId] = useState("");
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState<Record<number, PracticeQuestion["correctAnswer"]>>({});
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [coursePickerOpen, setCoursePickerOpen] = useState(false);
  const [courseSearch, setCourseSearch] = useState("");
  const coursePickerRef = useRef<HTMLDivElement>(null);
  const coursePickerButtonRef = useRef<HTMLButtonElement>(null);
  const courseSearchRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<() => Promise<void>>(async () => undefined);
  const submissionStartedRef = useRef(false);
  const durationSeconds = Number(count) * 60;
  const sortedCourses = useMemo(
    () => [...courses].sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) || a.code.localeCompare(b.code)),
    [courses],
  );
  const filteredCourses = sortedCourses.filter((course) => `${course.code} ${course.title}`.toLowerCase().includes(courseSearch.trim().toLowerCase()));
  const questionTypeLabel = questionType === "MIXED" ? "Mixed" : questionType === "MCQ" ? "Multiple Choice" : "Fill in the Blank";
  const disabledReason = !courseId ? "Choose a course to continue" : !topic.trim() ? "Add a topic to continue" : "";

  useEffect(() => {
    if (!coursePickerOpen) return;
    function closePicker(event: PointerEvent) {
      if (event.target instanceof Node && !coursePickerRef.current?.contains(event.target)) setCoursePickerOpen(false);
    }
    function handlePickerKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setCoursePickerOpen(false);
        coursePickerButtonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closePicker);
    document.addEventListener("keydown", handlePickerKey);
    courseSearchRef.current?.focus();
    return () => {
      document.removeEventListener("pointerdown", closePicker);
      document.removeEventListener("keydown", handlePickerKey);
    };
  }, [coursePickerOpen]);

  useEffect(() => {
    if (!attemptId || submitted || secondsRemaining <= 0) {
      if (attemptId && !submitted && secondsRemaining === 0) void submitRef.current();
      return;
    }
    const timer = window.setTimeout(() => setSecondsRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [attemptId, secondsRemaining, submitted]);

  async function generatePractice() {
    if (!courseId || !topic.trim()) return;
    setLoading(true);
    setError("");
    setQuestions([]);
    setAttemptId("");
    setCurrentQuestion(0);
    setAnswers({});
    setChecked({});
    setSubmitted(false);
    setSecondsRemaining(0);
    submissionStartedRef.current = false;
    try {
      const data = await requestAi<{ attemptId: string; practice: { questions: PracticeQuestion[] }; usage: Usage }>("/api/ai/practice", {
        courseId,
        topic: topic.trim(),
        count: Number(count),
        questionType,
      });
      if (!data.attemptId || !Array.isArray(data.practice?.questions) || data.practice.questions.length !== Number(count)) {
        throw new Error("The generated practice set was incomplete. Please try again.");
      }
      setQuestions(data.practice.questions);
      setSecondsRemaining(durationSeconds);
      setAttemptId(data.attemptId);
      setRemaining(data.usage.remaining);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not generate practice questions.");
    } finally {
      setLoading(false);
    }
  }

  async function generate(event: FormEvent) {
    event.preventDefault();
    await generatePractice();
  }

  async function submitPractice() {
    if (!attemptId || submitting || submissionStartedRef.current) return;
    submissionStartedRef.current = true;
    setSubmitting(true);
    setError("");
    try {
      const data = await requestAi<{ result: { id: string; totalQuestions: number; correctAnswers: number; unanswered: number; percentage: number; timeUsed: number } }>("/api/ai/practice/submit", {
        attemptId,
        answers: Object.fromEntries(Object.entries(answers).map(([position, answer]) => [position, answer])),
      });
      setSubmitted(true);
      onSubmitted(data.result.id, data.result, courseId);
    } catch (requestError) {
      submissionStartedRef.current = false;
      setError(requestError instanceof Error ? requestError.message : "Could not save your practice results.");
    } finally {
      setSubmitting(false);
    }
  }
  useEffect(() => {
    submitRef.current = submitPractice;
  });

  const question = questions[currentQuestion];
  const answeredCount = Object.values(answers).filter((answer) => typeof answer === "string" && answer.trim()).length;
  const correctCount = questions.reduce(
    (total, item, index) => total + (String(answers[index] ?? "").trim().toLowerCase() === item.correctAnswer.trim().toLowerCase() ? 1 : 0),
    0,
  );
  const incorrectCount = answeredCount - correctCount;
  const unansweredCount = questions.length - answeredCount;
  const percentage = questions.length ? Math.round((correctCount / questions.length) * 100) : 0;
  const selectedCourse = courses.find((course) => course.id === courseId);

  const minutesRemaining = Math.floor(secondsRemaining / 60).toString().padStart(2, "0");
  const secondsPart = (secondsRemaining % 60).toString().padStart(2, "0");
  const formattedTime = `${minutesRemaining}:${secondsPart}`;

  return <section className={practiceStyles.page}>
    <div className="ai-practice-heading">
      <div className="eyebrow">CUSTOM PRACTICE</div>
      <h1>Build a practice set.</h1>
      <p>Choose a course, topic and question count. Generated questions stay separate from the official question bank.</p>
    </div>
    <div className="ai-practice-notice">
      <Sparkles size={16} aria-hidden="true" />
      <p>AI-generated practice. Not official NOUN past questions and never added to your question bank. Results are saved in Mock History as AI Practice.</p>
    </div>
    <form className="ai-practice-form-redesigned" onSubmit={generate}>
      {loading ? (
        <div className="ai-practice-generating" role="status" aria-live="polite">
          <div className="ai-practice-generating-icon"><LoaderCircle size={25} aria-hidden="true" /></div>
          <h2>Generating your questions…</h2>
          <p>{Number(count)} questions on {topic.trim()} · {selectedCourse?.code ?? "your course"}</p>
          <div className="ai-practice-progress" aria-hidden="true"><span /></div>
        </div>
      ) : (
        <>
          <div className="ai-practice-fields">
            <div className="ai-practice-field">
              <span className="ai-practice-field-label"><b>1</b> Course</span>
              <div className="ai-practice-course-picker" ref={coursePickerRef}>
                <button
                  type="button"
                  className="ai-practice-course-trigger"
                  role="combobox"
                  aria-label={`1 Course, ${selectedCourse ? `${selectedCourse.code} ${selectedCourse.title}` : "Choose a course"}`}
                  aria-required="true"
                  aria-expanded={coursePickerOpen}
                  aria-controls="ai-practice-course-options"
                  aria-haspopup="listbox"
                  onClick={() => { setCoursePickerOpen((open) => !open); setCourseSearch(""); }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setCoursePickerOpen(true);
                    }
                  }}
                  ref={coursePickerButtonRef}
                >
                  {selectedCourse ? (
                    <>
                      <span className="ai-practice-course-mark">{selectedCourse.code.slice(0, 1)}</span>
                      <span className="ai-practice-course-current"><strong>{selectedCourse.code}</strong><small>{selectedCourse.title}</small></span>
                    </>
                  ) : <span className="ai-practice-course-placeholder">Choose a course</span>}
                  <ChevronDown size={17} aria-hidden="true" />
                </button>
                {coursePickerOpen && (
                  <div className="ai-practice-course-menu">
                    <label className="ai-practice-course-search">
                      <Search size={16} aria-hidden="true" />
                      <input
                        ref={courseSearchRef}
                        type="search"
                        aria-label="Filter courses by code or title"
                        placeholder="Search courses"
                        value={courseSearch}
                        onChange={(event) => setCourseSearch(event.target.value)}
                      />
                    </label>
                    <div className="ai-practice-course-options" id="ai-practice-course-options" role="listbox" aria-label="Courses">
                      {filteredCourses.length ? filteredCourses.map((course) => (
                        <button
                          type="button"
                          role="option"
                          aria-selected={course.id === courseId}
                          key={course.id}
                          onClick={() => {
                            setCourseId(course.id);
                            setCoursePickerOpen(false);
                            setCourseSearch("");
                            coursePickerButtonRef.current?.focus();
                          }}
                        >
                          <span className="ai-practice-course-mark">{course.code.slice(0, 1)}</span>
                          <span className="ai-practice-course-current"><strong>{course.code}</strong><small>{course.title}</small></span>
                        </button>
                      )) : <p>{courses.length ? "No courses match your search." : "No courses available yet."}</p>}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="ai-practice-field">
              <label className="ai-practice-field-label" htmlFor="ai-practice-topic"><b>2</b> Topic</label>
              <div className="ai-practice-topic-wrap">
                <input id="ai-practice-topic" value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={300} placeholder="e.g. opportunity cost" required />
                {topic && <button type="button" aria-label="Clear topic" onClick={() => setTopic("")}><X size={17} aria-hidden="true" /></button>}
              </div>
              <div className="ai-practice-suggestions" role="group" aria-label="Suggested topics">
                {["Key definitions", "Important concepts", "Common exam questions"].map((suggestion) => (
                  <button type="button" key={suggestion} onClick={() => setTopic(suggestion)}><span>{suggestion}</span></button>
                ))}
              </div>
            </div>

            <div className="ai-practice-field">
              <span className="ai-practice-field-label"><b>3</b> Question type</span>
              <div className="ai-practice-segments" role="radiogroup" aria-label="Question type">
                {([
                  ["MCQ", "Multiple Choice (MCQ)", "MCQ"],
                  ["FBQ", "Fill in the Blank (FBQ)", "FBQ"],
                  ["MIXED", "Mixed", "Mixed"],
                ] as const).map(([value, label, compactLabel]) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={questionType === value}
                    aria-label={label}
                    className={questionType === value ? "selected" : ""}
                    key={value}
                    onClick={() => setQuestionType(value)}
                  ><span className="ai-practice-segment-full">{label}</span><span className="ai-practice-segment-short">{compactLabel}</span></button>
                ))}
              </div>
            </div>

            <div className="ai-practice-field">
              <span className="ai-practice-field-label"><b>4</b> Questions and time</span>
              <div className="ai-practice-count-options" role="radiogroup" aria-label="Question count and time">
                {[10, 20, 30, 40, 50].map((value) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={count === String(value)}
                    className={count === String(value) ? "selected" : ""}
                    key={value}
                    onClick={() => setCount(String(value))}
                  ><strong>{value}</strong><small>{value} mins</small></button>
                ))}
              </div>
            </div>

            <div className="ai-practice-summary" aria-live="polite">
              <Clock size={17} aria-hidden="true" />
              <span>{Number(count)} questions · {Number(count)} mins · {questionTypeLabel}{topic.trim() ? ` · ${topic.trim()}` : ""}</span>
            </div>
          </div>
          {error && !questions.length && (
            <div className="ai-practice-inline-error" role="alert">
              <div><strong>Couldn&apos;t generate questions. Try again.</strong><p>{error}</p></div>
              <button type="button" disabled={!courseId || !topic.trim()} onClick={() => void generatePractice()}>Retry</button>
            </div>
          )}
          <div className="ai-practice-submit-wrap">
            <button className="ai-practice-generate-button" type="submit" disabled={loading || !courseId || !topic.trim()}>
              Generate practice <ArrowRight size={17} aria-hidden="true" />
            </button>
            {disabledReason && <p className="ai-practice-disabled-reason">{disabledReason}</p>}
          </div>
        </>
      )}
    </form>
    {error && questions.length > 0 && <p className="ai-error" role="alert">{error}</p>}
    {remaining !== null && <small className="ai-usage-note">{remaining} AI requests remaining today</small>}
    {questions.length > 0 && !submitted && question && <div className="ai-practice-session">
      <div className="ai-practice-session-heading">
        <div><strong>{selectedCourse ? `${selectedCourse.code} · ${selectedCourse.title}` : "Practice set"}</strong><small>{answeredCount} of {questions.length} answered</small></div>
        <progress value={currentQuestion + 1} max={questions.length} aria-label={`Question ${currentQuestion + 1} of ${questions.length}`} />
        <div className={`practice-countdown ${secondsRemaining < 60 ? "urgent" : ""}`} aria-live="off"><span aria-hidden="true">◷</span> {formattedTime}</div>
      </div>
      <div className="ai-practice-workspace">
      <aside className="ai-practice-desktop-sidebar">
        <section className="ai-practice-palette question-palette-card">
          <strong>Questions</strong>
          <small>{answeredCount} of {questions.length} answered</small>
          <div className="question-dots">
            {questions.map((item, index) => <button type="button" key={index} aria-label={`Go to question ${index + 1}${answers[index]?.trim() ? ", answered" : ""}`} aria-current={currentQuestion === index ? "step" : undefined} className={`${currentQuestion === index ? "current" : ""} ${answers[index]?.trim() ? "answered" : ""}`.trim()} onClick={() => setCurrentQuestion(index)}>{index + 1}</button>)}
          </div>
        </section>
        <button className="button ai-practice-submit-button ai-practice-submit-bottom" type="button" onClick={submitPractice} disabled={submitting}>{submitting ? "Saving results…" : "Submit Practice"}</button>
      </aside>
      <main className="question-stage ai-practice-stage">
        <div className="question-topline">
          <span>QUESTION {String(currentQuestion + 1).padStart(2, "0")} <b>/ {String(questions.length).padStart(2, "0")}</b></span>
          <span className="text-xs font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">Generated by AI</span>
        </div>
        <div className="question-card ai-practice-question-card">
          <span className="question-type-label">{question.questionType === "FBQ" ? "FILL IN THE BLANK" : question.questionType === "TF" ? "TRUE / FALSE" : "MULTIPLE CHOICE"}</span>
          <span className={`ai-source-label ${question.sourceType === "pdf_material" ? "course-notes" : "general-background"}`}>
            {question.sourceType === "pdf_material" ? "From course notes" : "General background"}
            {question.sourcePages.length > 0 && <small> · p. {question.sourcePages.join(", ")}</small>}
          </span>
          <h1>{question.question}</h1>
          {question.questionType === "FBQ" ? <label className="fbq-answer">Your answer<input type="text" autoComplete="off" value={answers[currentQuestion] ?? ""} onChange={(event) => { setAnswers((previous) => ({ ...previous, [currentQuestion]: event.target.value })); setChecked((previous) => ({ ...previous, [currentQuestion]: false })); }} placeholder="Type your answer" /></label> : <div className="answer-options">
            {(["A", "B", "C", "D"] as const).map((letter) => (
              question.options[letter] ? (
              <label className={`answer-radio ${answers[currentQuestion] === letter ? "selected" : ""}`} key={letter}>
                <input
                  type="radio"
                  name={`ai-practice-question-${currentQuestion}`}
                  value={letter}
                  checked={answers[currentQuestion] === letter}
                  onChange={() => {
                    setAnswers((previous) => ({ ...previous, [currentQuestion]: letter }));
                    setChecked((previous) => ({ ...previous, [currentQuestion]: false }));
                  }}
                />
                <span>{letter}</span>
                <p>{question.options[letter]}</p>
              </label>
              ) : null
            ))}
          </div>}
          <div className="ai-practice-check">
            <button
              className="ai-quiet-button"
              type="button"
              disabled={!answers[currentQuestion]?.trim()}
              aria-expanded={!!checked[currentQuestion]}
              onClick={() => setChecked((previous) => ({ ...previous, [currentQuestion]: !previous[currentQuestion] }))}
            >
              {checked[currentQuestion] ? "Hide explanation" : "Check answer"}
            </button>
            {checked[currentQuestion] && <div className={`ai-practice-answer ${String(answers[currentQuestion] ?? "").trim().toLowerCase() === question.correctAnswer.trim().toLowerCase() ? "correct" : "incorrect"}`} role="status">
              <strong>{String(answers[currentQuestion] ?? "").trim().toLowerCase() === question.correctAnswer.trim().toLowerCase() ? "Correct!" : `Not quite — the answer is ${question.questionType === "FBQ" ? question.correctAnswer : `${question.correctAnswer}. ${question.options[question.correctAnswer as keyof typeof question.options] ?? ""}`}.`}</strong>
              <p>{question.explanation}</p>
            </div>}
          </div>
        </div>
        <div className="question-footer ai-practice-footer">
          <button className="button button-light" type="button" disabled={currentQuestion === 0} onClick={() => setCurrentQuestion((value) => Math.max(0, value - 1))}>← Previous</button>
          <button className="button ai-practice-next-button" type="button" disabled={currentQuestion === questions.length - 1} onClick={() => setCurrentQuestion((value) => Math.min(questions.length - 1, value + 1))}>Next →</button>
        </div>
        <section className="ai-practice-palette question-palette-card ai-practice-mobile-palette">
          <strong>Questions</strong>
          <small>{answeredCount} of {questions.length} answered</small>
          <div className="question-dots">
            {questions.map((item, index) => <button type="button" key={index} aria-label={`Go to question ${index + 1}${answers[index]?.trim() ? ", answered" : ""}`} aria-current={currentQuestion === index ? "step" : undefined} className={`${currentQuestion === index ? "current" : ""} ${answers[index]?.trim() ? "answered" : ""}`.trim()} onClick={() => setCurrentQuestion(index)}>{index + 1}</button>)}
          </div>
        </section>
        <button className="button ai-practice-submit-button ai-practice-submit-bottom ai-practice-mobile-submit" type="button" onClick={submitPractice} disabled={submitting}>{submitting ? "Saving results…" : "Submit Practice"}</button>
      </main>
      </div>
    </div>}
    {questions.length > 0 && submitted && <div className="ai-practice-results">
      <div className="ai-practice-result-hero">
        <div className="eyebrow">PRACTICE COMPLETE</div>
        <h2>Your results</h2>
        <strong className="ai-practice-score">{correctCount}<span> / {questions.length}</span></strong>
        <p>{percentage}% score · {answeredCount} answered · {unansweredCount} unanswered</p>
        <div className="ai-practice-breakdown">
          <span><strong>{correctCount}</strong> Correct</span>
          <span><strong>{incorrectCount}</strong> Incorrect</span>
          <span><strong>{unansweredCount}</strong> Unanswered</span>
        </div>
      </div>
      <div className="ai-practice-review">
        <div className="section-row"><div><h2>Answer key review</h2><p>Review your selections and explanations.</p></div></div>
        {questions.map((item, index) => {
          const selected = answers[index];
          const isCorrect = String(selected ?? "").trim().toLowerCase() === item.correctAnswer.trim().toLowerCase();
          const selectedText = selected
            ? item.questionType === "FBQ" ? selected : `${selected}. ${item.options[selected as keyof typeof item.options] ?? ""}`
            : "Not answered";
          const correctText = item.questionType === "FBQ"
            ? item.correctAnswer
            : `${item.correctAnswer}. ${item.options[item.correctAnswer as keyof typeof item.options] ?? ""}`;
          return <article className={`ai-practice-review-item ${selected ? (isCorrect ? "correct" : "incorrect") : "unanswered"}`} key={`${index}-${item.question}`}>
            <div className="eyebrow">QUESTION {String(index + 1).padStart(2, "0")} · {selected ? (isCorrect ? "CORRECT" : "INCORRECT") : "UNANSWERED"}</div>
            <span className={`ai-source-label ${item.sourceType === "pdf_material" ? "course-notes" : "general-background"}`}>
              {item.sourceType === "pdf_material" ? "From course notes" : "General background"}
            </span>
            <h3>{item.question}</h3>
            <p><strong>Your answer:</strong> {selectedText}</p>
            <p><strong>Correct answer:</strong> {correctText}</p>
            <div className="ai-practice-answer"><strong>Explanation</strong><p>{item.explanation}</p></div>
          </article>;
        })}
      </div>
      <button className="button button-secondary" type="button" onClick={onOpenReview}>Open saved attempt review <span aria-hidden="true">→</span></button>
      <button className="button" type="button" onClick={() => { setQuestions([]); setAnswers({}); setChecked({}); setSubmitted(false); setCurrentQuestion(0); }}>Create another practice set <span aria-hidden="true">→</span></button>
    </div>}
  </section>;
}
