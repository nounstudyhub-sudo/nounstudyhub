import mongoose, { Schema, Types } from "mongoose";

const objectId = Schema.Types.ObjectId;
const commonOptions = { versionKey: false as const };

export interface UserRecord {
  _id: Types.ObjectId;
  username: string;
  passwordHash: string | null;
  email?: string;
  emailVerified?: boolean;
  supabaseUserId?: string;
  authProviders?: string[];
  matriculationNumber: string;
  phoneNumber: string | null;
  role: string;
  isActive: boolean;
  lastNotifiedRank: number | null;
  createdAt: Date;
}

interface StudyChatMessageRecord {
  role: "user" | "assistant";
  content: string;
  createdAt: Date;
}

interface StudyChatRecord {
  userId: Types.ObjectId;
  courseCode: string;
  messages: StudyChatMessageRecord[];
  updatedAt: Date;
}

const UserSchema = new Schema<UserRecord>({
  username: { type: String, required: true, trim: true, lowercase: true, minlength: 3, maxlength: 40 },
  passwordHash: { type: String, default: null },
  email: { type: String, trim: true, lowercase: true, maxlength: 254, default: undefined },
  emailVerified: { type: Boolean, default: false },
  supabaseUserId: { type: String, trim: true, default: undefined },
  authProviders: { type: [String], default: [] },
  matriculationNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
  phoneNumber: { type: String, default: null, maxlength: 30 },
  role: { type: String, required: true, default: "student", maxlength: 12 },
  isActive: { type: Boolean, required: true, default: true },
  lastNotifiedRank: { type: Number, default: null, min: 1 },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);

UserSchema.index({ username: 1 }, { unique: true, collation: { locale: "en", strength: 2 }, name: "users_username_ci_unique" });
UserSchema.index({ matriculationNumber: 1 }, { unique: true, name: "users_matriculation_unique" });
UserSchema.index({ email: 1 }, { unique: true, sparse: true, name: "users_email_unique" });
UserSchema.index({ supabaseUserId: 1 }, { unique: true, sparse: true, name: "users_supabase_id_unique" });
UserSchema.index({ role: 1, createdAt: -1, _id: -1 }, { name: "users_role_created_id" });
UserSchema.index({ createdAt: -1, _id: -1 }, { name: "users_created_id" });

const SessionSchema = new Schema({
  token: { type: String, required: true },
  userId: { type: objectId, ref: "User", required: true },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
SessionSchema.index({ token: 1 }, { unique: true, name: "sessions_token_unique" });
SessionSchema.index({ userId: 1 }, { name: "sessions_user" });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "sessions_expiry_ttl" });

const CourseSchema = new Schema({
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, default: "" },
  materialPdfUrl: { type: String, default: undefined },
  summaryPdfUrl: { type: String, default: undefined },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
CourseSchema.index({ code: 1 }, { unique: true, name: "courses_code_unique" });

const ModuleSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true, index: true },
  title: { type: String, required: true, maxlength: 160 },
  position: { type: Number, required: true, default: 0 },
  status: { type: String, enum: ["draft", "published", "rejected"], default: "published", required: true },
  source: { type: String, enum: ["ai", "manual"], default: "manual", required: true },
  aiProvider: { type: String, enum: ["groq", "openrouter", "gemini"], default: null },
  aiPriority: { type: Number, enum: [1, 2, 3], default: null },
  generatedAt: { type: Date, default: null },
  sourceFileHash: { type: String, default: null, maxlength: 64 },
  sourcePages: { type: [Number], default: [] },
  approvedAt: { type: Date, default: null },
  approvedBy: { type: objectId, ref: "User", default: null },
  pendingRevision: { type: Schema.Types.Mixed, default: null },
  coverage: { type: Schema.Types.Mixed, default: null },
  needsReview: { type: [Schema.Types.Mixed], default: [] },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);

const SummarySchema = new Schema({
  moduleId: { type: objectId, ref: "Module", required: true, index: true },
  title: { type: String, required: true, maxlength: 180 },
  content: { type: String, required: true },
  position: { type: Number, required: true, default: 0 },
  blocks: { type: [Schema.Types.Mixed], default: [] },
  status: { type: String, enum: ["draft", "published", "rejected"], default: "published", required: true },
  source: { type: String, enum: ["ai", "manual"], default: "manual", required: true },
  aiProvider: { type: String, enum: ["groq", "openrouter", "gemini"], default: null },
  aiPriority: { type: Number, enum: [1, 2, 3], default: null },
  generatedAt: { type: Date, default: null },
  sourceFileHash: { type: String, default: null, maxlength: 64 },
  sourcePages: { type: [Number], default: [] },
  approvedAt: { type: Date, default: null },
  approvedBy: { type: objectId, ref: "User", default: null },
  pendingRevision: { type: Schema.Types.Mixed, default: null },
  coverage: { type: Schema.Types.Mixed, default: null },
  needsReview: { type: [Schema.Types.Mixed], default: [] },
  updatedAt: { type: Date, required: true, default: Date.now },
}, commonOptions);

const QuestionBankSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true },
  year: { type: Number, default: null },
  name: { type: String, default: null, trim: true, maxlength: 120 },
  source: { type: String, enum: ["past_questions", "ai_summary"], default: "past_questions", required: true },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
QuestionBankSchema.index(
  { courseId: 1, year: 1 },
  { unique: true, partialFilterExpression: { year: { $type: "number" } }, name: "question_banks_course_year_unique" },
);
QuestionBankSchema.index(
  { courseId: 1, source: 1 },
  { unique: true, partialFilterExpression: { source: "ai_summary" }, name: "question_banks_course_ai_summary_unique" },
);

const QuestionSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true, index: true },
  bankId: { type: objectId, ref: "QuestionBank", required: true, index: true },
  sourceType: { type: String, enum: ["pdf_material", "academic_fallback", "ai_summary"], default: null },
  aiProvider: { type: String, enum: ["groq", "openrouter", "gemini"], default: null },
  aiPriority: { type: Number, enum: [1, 2, 3], default: null },
  aiAttempts: [{
    _id: false,
    provider: { type: String, enum: ["groq", "openrouter", "gemini"], required: true },
    ok: { type: Boolean, required: true },
    error: { type: String, default: null, maxlength: 250 },
  }],
  sourcePages: { type: [Number], default: [] },
  question: { type: String, required: true },
  questionType: { type: String, required: true, enum: ["MCQ", "FBQ", "TF"], default: "MCQ" },
  optionA: { type: String, default: null },
  optionB: { type: String, default: null },
  optionC: { type: String, default: null },
  optionD: { type: String, default: null },
  correctAnswer: { type: String, required: true },
  explanation: { type: String, default: null },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);

const MockAttemptSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true, index: true },
  courseId: { type: objectId, ref: "Course", required: true, index: true },
  type: { type: String, enum: ["PAST_QUESTION", "AI_PRACTICE"], default: "PAST_QUESTION", required: true },
  topic: { type: String, default: null },
  aiProvider: { type: String, enum: ["groq", "openrouter", "gemini"], default: null },
  aiPriority: { type: Number, enum: [1, 2, 3], default: null },
  aiAttempts: [{
    _id: false,
    provider: { type: String, enum: ["groq", "openrouter", "gemini"], required: true },
    ok: { type: Boolean, required: true },
    error: { type: String, default: null, maxlength: 250 },
  }],
  totalQuestions: { type: Number, required: true },
  correctAnswers: { type: Number, required: true, default: 0 },
  unanswered: { type: Number, required: true, default: 0 },
  percentage: { type: Number, required: true, default: 0 },
  timeLimit: { type: Number, required: true },
  timeUsed: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, default: null },
  startedAt: { type: Date, required: true, default: Date.now },
  submittedAt: { type: Date, default: null },
}, commonOptions);
MockAttemptSchema.index({ submittedAt: 1, type: 1 }, { name: "attempts_submitted_type" });
MockAttemptSchema.index({ userId: 1, submittedAt: -1 }, { name: "attempts_user_submitted" });
MockAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "mock_attempt_expiry_ttl" });

const MockAnswerSchema = new Schema({
  attemptId: { type: objectId, ref: "MockAttempt", required: true },
  questionId: { type: objectId, ref: "Question", default: null },
  position: { type: Number, required: true },
  questionType: { type: String, required: true, enum: ["MCQ", "FBQ", "TF"], default: "MCQ" },
  selectedAnswer: { type: String, default: null },
  correctAnswer: { type: String, required: true },
  expiresAt: { type: Date, default: null },
  questionSnapshot: {
    question: { type: String },
    questionType: { type: String, enum: ["MCQ", "FBQ", "TF"], default: "MCQ" },
    optionA: { type: String, default: null },
    optionB: { type: String, default: null },
    optionC: { type: String, default: null },
    optionD: { type: String, default: null },
    explanation: { type: String, default: null },
    sourceType: { type: String, enum: ["pdf_material", "academic_fallback", "ai_summary"], default: null },
    aiProvider: { type: String, enum: ["groq", "openrouter", "gemini"], default: null },
    aiPriority: { type: Number, enum: [1, 2, 3], default: null },
    sourcePages: { type: [Number], default: [] },
  },
}, commonOptions);
MockAnswerSchema.index({ attemptId: 1, position: 1 }, { unique: true, name: "answers_attempt_position_unique" });
MockAnswerSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "mock_answer_expiry_ttl" });

const FavoriteSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true },
  courseId: { type: objectId, ref: "Course", required: true },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
FavoriteSchema.index({ userId: 1, courseId: 1 }, { unique: true, name: "favorites_user_course_unique" });

const CourseViewSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true },
  courseId: { type: objectId, ref: "Course", required: true },
  viewedAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
CourseViewSchema.index({ userId: 1, courseId: 1 }, { unique: true, name: "views_user_course_unique" });

const StudyProgressSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true },
  courseId: { type: objectId, ref: "Course", required: true },
  activeModuleId: { type: objectId, ref: "Module", default: null },
  activeUnitId: { type: objectId, ref: "Summary", default: null },
  viewedModuleIds: { type: [objectId], default: [] },
  viewedUnitIds: { type: [objectId], default: [] },
  lastStudiedAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
StudyProgressSchema.index({ userId: 1, courseId: 1 }, { unique: true, name: "study_progress_user_course_unique" });

const StudyChatMessageSchema = new Schema({
  role: { type: String, required: true, enum: ["user", "assistant"] },
  content: { type: String, required: true, maxlength: 12000 },
  createdAt: { type: Date, required: true, default: Date.now },
}, { _id: false });

const StudyChatSchema = new Schema<StudyChatRecord>({
  userId: { type: objectId, ref: "User", required: true },
  courseCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
  messages: { type: [StudyChatMessageSchema], default: [] },
  updatedAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
StudyChatSchema.index({ userId: 1, courseCode: 1 }, { unique: true, name: "study_chat_user_course_unique" });

const CourseRequestSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true, index: true },
  requestText: { type: String, required: true, maxlength: 140 },
  courseCode: { type: String, default: null, maxlength: 20 },
  courseTitle: { type: String, default: null, maxlength: 160 },
  status: { type: String, required: true, default: "Pending", maxlength: 12 },
  courseId: { type: objectId, ref: "Course", default: null },
  declineReason: { type: String, default: null, maxlength: 500 },
  declineNote: { type: String, default: null, maxlength: 200 },
  decisionBy: { type: String, default: null, maxlength: 80 },
  decisionAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  supporters: {
    type: [{
      _id: false,
      userId: { type: objectId, ref: "User", required: true },
      supportedAt: { type: Date, required: true, default: Date.now },
    }],
    default: [],
  },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
CourseRequestSchema.index({ "supporters.userId": 1, status: 1 }, { name: "course_requests_supporter_status" });

const FlaggedQuestionSchema = new Schema({
  questionId: { type: objectId, ref: "Question", required: true },
  courseId: { type: objectId, ref: "Course", required: true },
  userId: { type: objectId, ref: "User", required: true },
  reason: { type: String, required: true, maxlength: 160 },
  note: { type: String, default: null, maxlength: 300 },
  status: { type: String, required: true, enum: ["pending", "raw_student_flag", "ready_for_approval", "approved", "edited", "resolved", "dismissed", "deleted"], default: "raw_student_flag" },
  origin: { type: String, enum: ["AI_ANALYZED", "RAW_FALLBACK"], default: "RAW_FALLBACK" },
  aiProvider: { type: String, enum: ["groq", "openrouter", "gemini"], default: null },
  aiPriority: { type: Number, enum: [1, 2, 3], default: null },
  attempts: [{
    _id: false,
    provider: { type: String, enum: ["groq", "openrouter", "gemini"], required: true },
    ok: { type: Boolean, required: true },
    error: { type: String, default: null, maxlength: 250 },
  }],
  resolvedAt: { type: Date, default: null },
  resolvedBy: { type: String, default: null, maxlength: 80 },
  aiProposal: {
    question: { type: String, default: null },
    questionType: { type: String, enum: ["MCQ", "FBQ", "TF"], default: null },
    optionA: { type: String, default: null },
    optionB: { type: String, default: null },
    optionC: { type: String, default: null },
    optionD: { type: String, default: null },
    correctAnswer: { type: String, default: null },
    reasoning: { type: String, default: null },
    pdfCitation: { type: String, default: null },
  },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
FlaggedQuestionSchema.index({ questionId: 1, userId: 1 }, { unique: true, name: "flagged_question_user_unique" });
FlaggedQuestionSchema.index({ status: 1, createdAt: -1 }, { name: "flagged_questions_status_created" });

const NotificationSchema = new Schema({
  recipientType: { type: String, enum: ["student", "admin"] },
  recipientId: { type: objectId, ref: "User", default: null },
  userId: { type: objectId, ref: "User", default: null, index: true },
  type: { type: String, required: true, default: "student", maxlength: 24 },
  title: { type: String, default: null, maxlength: 100 },
  message: { type: String, required: true },
  link: { type: String, default: null, maxlength: 80 },
  meta: { type: Schema.Types.Mixed, default: () => ({}) },
  isRead: { type: Boolean, default: false },
  read: { type: Boolean, required: true, default: false },
  readAt: { type: Date, default: null },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
NotificationSchema.index({ recipientType: 1, recipientId: 1, isRead: 1, createdAt: -1 }, { name: "notifications_recipient_read_created" });
NotificationSchema.index(
  { "meta.feature": 1, createdAt: -1 },
  {
    name: "admin_ai_failure_feature_created",
    partialFilterExpression: { recipientType: "admin", type: "ai_failure" },
  },
);

const NotificationReadReceiptSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true },
  notificationId: { type: objectId, ref: "Notification", required: true },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
NotificationReadReceiptSchema.index({ userId: 1, notificationId: 1 }, { unique: true, name: "notification_read_receipt_user_notification_unique" });

const NotificationReadWatermarkSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true },
  readThrough: { type: Date, required: true },
  clearedThrough: { type: Date, default: null },
}, commonOptions);
NotificationReadWatermarkSchema.index({ userId: 1 }, { unique: true, name: "notification_read_watermarks_user_unique" });

const AdminImportSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true, index: true },
  bankId: { type: objectId, ref: "QuestionBank", required: true, index: true },
  questionCount: { type: Number, required: true },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);

const AiUsageSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true },
  day: { type: String, required: true },
  count: { type: Number, required: true, default: 0, min: 0 },
  expiresAt: { type: Date, required: true },
}, commonOptions);
AiUsageSchema.index({ userId: 1, day: 1 }, { unique: true, name: "ai_usage_user_day_unique" });
AiUsageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "ai_usage_expiry_ttl" });

const CourseMaterialJobSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true },
  kind: { type: String, required: true, enum: ["material", "summary"] },
  sourceUrl: { type: String, required: true },
  fileHash: { type: String, default: null, maxlength: 64 },
  status: { type: String, required: true, enum: ["pending", "processing", "complete", "failed", "no_text", "not_started", "queued"], default: "pending" },
  extractionStatus: { type: String, enum: ["not_started", "queued", "processing", "done", "failed"], default: "queued" },
  extractionStage: { type: String, enum: ["downloading", "reading", "cleaning", "indexing"], default: "downloading" },
  attempts: { type: Number, required: true, default: 0, min: 0 },
  pageCount: { type: Number, required: true, default: 0, min: 0 },
  pagesProcessed: { type: Number, required: true, default: 0, min: 0 },
  pagesTotal: { type: Number, required: true, default: 0, min: 0 },
  wordCount: { type: Number, required: true, default: 0, min: 0 },
  extractedChars: { type: Number, required: true, default: 0, min: 0 },
  chunkCount: { type: Number, required: true, default: 0, min: 0 },
  error: { type: String, default: null, maxlength: 300 },
  errorCode: { type: String, default: null, maxlength: 120 },
  errorMessage: { type: String, default: null, maxlength: 300 },
  errorDetail: { type: String, default: null, maxlength: 2000 },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  createdAt: { type: Date, required: true, default: Date.now },
  updatedAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
CourseMaterialJobSchema.index({ courseId: 1, kind: 1 }, { unique: true, name: "course_material_jobs_course_kind_unique" });
CourseMaterialJobSchema.index({ status: 1, updatedAt: 1 }, { name: "course_material_jobs_status_updated" });

const CourseMaterialChunkSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true },
  kind: { type: String, required: true, enum: ["material", "summary"] },
  sourceUrl: { type: String, required: true },
  index: { type: Number, required: true, min: 0 },
  pageStart: { type: Number, required: true, min: 1 },
  pageEnd: { type: Number, required: true, min: 1 },
  text: { type: String, required: true, maxlength: 2400 },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
CourseMaterialChunkSchema.index({ courseId: 1, kind: 1, sourceUrl: 1, index: 1 }, { unique: true, name: "course_material_chunks_source_index_unique" });
CourseMaterialChunkSchema.index({ text: "text" }, { name: "course_material_chunks_text" });

const AiSummaryJobSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true },
  status: { type: String, required: true, enum: ["pending", "processing", "complete", "failed", "no_source"], default: "pending" },
  sourceMaterialUrl: { type: String, default: null },
  sourceSummaryUrl: { type: String, default: null },
  bankId: { type: objectId, ref: "QuestionBank", default: null },
  generatedCount: { type: Number, required: true, default: 0, min: 0 },
  aiProvider: { type: String, enum: ["groq", "openrouter", "gemini"], default: null },
  aiPriority: { type: Number, enum: [1, 2, 3], default: null },
  attempts: [{
    _id: false,
    provider: { type: String, enum: ["groq", "openrouter", "gemini"], required: true },
    ok: { type: Boolean, required: true },
    error: { type: String, default: null, maxlength: 250 },
  }],
  error: { type: String, default: null, maxlength: 300 },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  createdAt: { type: Date, required: true, default: Date.now },
  updatedAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
AiSummaryJobSchema.index({ courseId: 1 }, { unique: true, name: "ai_summary_jobs_course_unique" });
AiSummaryJobSchema.index({ status: 1, updatedAt: 1 }, { name: "ai_summary_jobs_status_updated" });

const SummaryBatchSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true, index: true },
  fileHash: { type: String, required: true, maxlength: 64 },
  status: { type: String, required: true, enum: ["queued", "processing", "ready_for_review", "approved", "failed"], default: "queued" },
  counts: {
    modules: { type: Number, default: 0, min: 0 },
    units: { type: Number, default: 0, min: 0 },
    needsReview: { type: Number, default: 0, min: 0 },
  },
  notifiedAdminAt: { type: Date, default: null },
  notifiedStudentsAt: { type: Date, default: null },
  aiProvider: { type: String, enum: ["groq", "openrouter", "gemini"], default: null },
  aiPriority: { type: Number, enum: [1, 2, 3], default: null },
  attempts: { type: [Schema.Types.Mixed], default: [] },
  progress: { type: Schema.Types.Mixed, default: null },
  error: { type: String, default: null, maxlength: 500 },
  createdAt: { type: Date, required: true, default: Date.now },
  updatedAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
SummaryBatchSchema.index({ courseId: 1, fileHash: 1 }, { unique: true, name: "summary_batches_course_file_unique" });

const SummaryAuditSchema = new Schema({
  courseId: { type: objectId, ref: "Course", required: true, index: true },
  moduleId: { type: objectId, ref: "Module", default: null },
  unitId: { type: objectId, ref: "Summary", default: null },
  action: { type: String, required: true, enum: ["approve", "reject", "delete", "rename", "move", "convert", "resolve_review"], maxlength: 30 },
  actor: { type: String, required: true, maxlength: 160 },
  detail: { type: Schema.Types.Mixed, default: null },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
SummaryAuditSchema.index({ courseId: 1, createdAt: -1 }, { name: "summary_audit_course_created" });

const AdminAuditSchema = new Schema({
  action: { type: String, required: true, enum: ["users_export"], maxlength: 30 },
  actor: { type: String, required: true, maxlength: 160 },
  detail: { type: Schema.Types.Mixed, default: null },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
AdminAuditSchema.index({ createdAt: -1 }, { name: "admin_audit_created" });

const LeaderboardCacheSchema = new Schema({
  key: { type: String, required: true },
  payload: { type: Schema.Types.Mixed, required: true },
  expiresAt: { type: Date, required: true },
}, commonOptions);
LeaderboardCacheSchema.index({ key: 1 }, { unique: true, name: "leaderboard_cache_key_unique" });
LeaderboardCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "leaderboard_cache_expiry_ttl" });

const LeaderboardSnapshotSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true },
  cohortKey: { type: String, required: true },
  rank: { type: Number, required: true, min: 1 },
  change: { type: Number, default: null },
  firstPlaceStudentId: { type: objectId, ref: "User", required: true },
  computedAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
LeaderboardSnapshotSchema.index({ userId: 1, cohortKey: 1 }, { unique: true, name: "leaderboard_snapshot_user_cohort_unique" });

const LeaderboardEventSchema = new Schema({
  eventId: { type: String, required: true },
  recipientId: { type: objectId, ref: "User", required: true },
  type: { type: String, required: true, enum: ["assigned", "climbed", "dropped", "new_first"] },
  title: { type: String, required: true, maxlength: 120 },
  message: { type: String, required: true, maxlength: 240 },
  rank: { type: Number, required: true, min: 1 },
  change: { type: Number, default: null },
  seenAt: { type: Date, default: null },
  createdAt: { type: Date, required: true, default: Date.now },
}, commonOptions);
LeaderboardEventSchema.index({ eventId: 1, recipientId: 1 }, { unique: true, name: "leaderboard_event_recipient_unique" });

const LeaderboardNotificationStateSchema = new Schema({
  userId: { type: objectId, ref: "User", required: true },
  notificationId: { type: objectId, ref: "Notification", default: null },
  lastSentAt: { type: Date, required: true, default: () => new Date(0) },
}, commonOptions);
LeaderboardNotificationStateSchema.index({ userId: 1 }, { unique: true, name: "leaderboard_notification_state_user_unique" });

const SemesterResultCourseSchema = new Schema({
  course_code: { type: String, required: true, trim: true, uppercase: true, maxlength: 160 },
  course_title: { type: String, required: true, trim: true, maxlength: 160 },
  credit_unit: { type: Number, required: true, min: 1, max: 6, validate: Number.isInteger },
  score: { type: Number, required: true, min: 0, max: 100 },
  grade: { type: String, required: true, enum: ["A", "B", "C", "D", "E", "F"] },
  grade_point: { type: Number, required: true, min: 0, max: 5, validate: Number.isInteger },
}, { _id: false });

const SemesterResultSchema = new Schema({
  user_id: { type: objectId, ref: "User", required: true },
  semester_name: { type: String, required: true, trim: true, maxlength: 120 },
  courses: { type: [SemesterResultCourseSchema], required: true, default: [] },
  semester_gpa: { type: Number, required: true, min: 0, max: 5 },
  total_credits: { type: Number, required: true, min: 1, validate: Number.isInteger },
  total_points: { type: Number, required: true, min: 0, validate: Number.isInteger },
  created_at: { type: Date, required: true, default: Date.now },
  updated_at: { type: Date, required: true, default: Date.now },
}, { versionKey: false, collection: "semester_results" });
SemesterResultSchema.index({ user_id: 1, created_at: -1 }, { name: "semester_results_user_created" });

export const User = mongoose.models.User || mongoose.model<UserRecord>("User", UserSchema, "users");
export const Session = mongoose.models.Session || mongoose.model("Session", SessionSchema, "sessions");
export const Course = mongoose.models.Course || mongoose.model("Course", CourseSchema, "courses");
export const Module = mongoose.models.Module || mongoose.model("Module", ModuleSchema, "modules");
export const Summary = mongoose.models.Summary || mongoose.model("Summary", SummarySchema, "summaries");
export const QuestionBank = mongoose.models.QuestionBank || mongoose.model("QuestionBank", QuestionBankSchema, "questionBanks");
export const Question = mongoose.models.Question || mongoose.model("Question", QuestionSchema, "questions");
export const MockAttempt = mongoose.models.MockAttempt || mongoose.model("MockAttempt", MockAttemptSchema, "mockAttempts");
export const MockAnswer = mongoose.models.MockAnswer || mongoose.model("MockAnswer", MockAnswerSchema, "mockAnswers");
export const Favorite = mongoose.models.Favorite || mongoose.model("Favorite", FavoriteSchema, "favorites");
export const CourseView = mongoose.models.CourseView || mongoose.model("CourseView", CourseViewSchema, "courseViews");
export const StudyProgress = mongoose.models.StudyProgress || mongoose.model("StudyProgress", StudyProgressSchema, "studyProgress");
export const StudyChat = mongoose.models.StudyChat || mongoose.model<StudyChatRecord>("StudyChat", StudyChatSchema, "studyChats");
export const CourseRequest = mongoose.models.CourseRequest || mongoose.model("CourseRequest", CourseRequestSchema, "courseRequests");
export const FlaggedQuestion = mongoose.models.FlaggedQuestion || mongoose.model("FlaggedQuestion", FlaggedQuestionSchema, "flaggedQuestions");
export const Notification = mongoose.models.Notification || mongoose.model("Notification", NotificationSchema, "notifications");
export const NotificationReadReceipt = mongoose.models.NotificationReadReceipt || mongoose.model("NotificationReadReceipt", NotificationReadReceiptSchema, "notificationReadReceipts");
export const NotificationReadWatermark = mongoose.models.NotificationReadWatermark || mongoose.model("NotificationReadWatermark", NotificationReadWatermarkSchema, "notificationReadWatermarks");
export const AdminImport = mongoose.models.AdminImport || mongoose.model("AdminImport", AdminImportSchema, "adminImports");
export const AiUsage = mongoose.models.AiUsage || mongoose.model("AiUsage", AiUsageSchema, "aiUsage");
export const CourseMaterialJob = mongoose.models.CourseMaterialJob || mongoose.model("CourseMaterialJob", CourseMaterialJobSchema, "courseMaterialJobs");
export const CourseMaterialChunk = mongoose.models.CourseMaterialChunk || mongoose.model("CourseMaterialChunk", CourseMaterialChunkSchema, "courseMaterialChunks");
export const AiSummaryJob = mongoose.models.AiSummaryJob || mongoose.model("AiSummaryJob", AiSummaryJobSchema, "aiSummaryJobs");
export const SummaryBatch = mongoose.models.SummaryBatch || mongoose.model("SummaryBatch", SummaryBatchSchema, "summaryBatches");
export const SummaryAudit = mongoose.models.SummaryAudit || mongoose.model("SummaryAudit", SummaryAuditSchema, "summaryAudits");
export const AdminAudit = mongoose.models.AdminAudit || mongoose.model("AdminAudit", AdminAuditSchema, "adminAudits");
export const LeaderboardCache = mongoose.models.LeaderboardCache || mongoose.model("LeaderboardCache", LeaderboardCacheSchema, "leaderboardCaches");
export const LeaderboardSnapshot = mongoose.models.LeaderboardSnapshot || mongoose.model("LeaderboardSnapshot", LeaderboardSnapshotSchema, "leaderboardSnapshots");
export const LeaderboardEvent = mongoose.models.LeaderboardEvent || mongoose.model("LeaderboardEvent", LeaderboardEventSchema, "leaderboardEvents");
export const LeaderboardNotificationState = mongoose.models.LeaderboardNotificationState || mongoose.model("LeaderboardNotificationState", LeaderboardNotificationStateSchema, "leaderboardNotificationStates");
export const SemesterResult = mongoose.models.SemesterResult || mongoose.model("SemesterResult", SemesterResultSchema, "semester_results");

export function idString(value: unknown): string {
  return value instanceof Types.ObjectId ? value.toString() : String(value ?? "");
}

export function withId<T extends { _id: unknown }>(document: T) {
  const { _id, ...fields } = document;
  return { id: idString(_id), ...fields };
}

export function objectIdOrNull(value: unknown) {
  return Types.ObjectId.isValid(String(value ?? "")) ? new Types.ObjectId(String(value)) : null;
}
