import "dotenv/config";
import mongoose from "mongoose";

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error("MONGODB_URI is required to create indexes.");
const databaseName = process.env.MONGODB_DB?.trim() || new URL(uri).pathname.replace(/^\/+/, "") || "test";

const indexes = {
  users: [
    [{ username: 1 }, { unique: true, collation: { locale: "en", strength: 2 }, name: "users_username_ci_unique" }],
    [{ matriculationNumber: 1 }, { unique: true, name: "users_matriculation_unique" }],
    [{ email: 1 }, { unique: true, sparse: true, name: "users_email_unique" }],
    [{ supabaseUserId: 1 }, { unique: true, sparse: true, name: "users_supabase_id_unique" }],
    [{ role: 1, createdAt: -1, _id: -1 }, { name: "users_role_created_id" }],
    [{ createdAt: -1, _id: -1 }, { name: "users_created_id" }],
  ],
  sessions: [
    [{ token: 1 }, { unique: true, name: "sessions_token_unique" }],
    [{ userId: 1 }, { name: "sessions_user" }],
    [{ expiresAt: 1 }, { expireAfterSeconds: 0, name: "sessions_expiry_ttl" }],
  ],
  courses: [[{ code: 1 }, { unique: true, name: "courses_code_unique" }]],
  modules: [[{ courseId: 1, position: 1 }, { name: "modules_course_position" }]],
  summaries: [[{ moduleId: 1 }, { name: "summaries_module" }]],
  questionBanks: [
    [{ courseId: 1, year: 1 }, { unique: true, partialFilterExpression: { year: { $type: "number" } }, name: "question_banks_course_year_unique" }],
    [{ courseId: 1, source: 1 }, { unique: true, partialFilterExpression: { source: "ai_summary" }, name: "question_banks_course_ai_summary_unique" }],
  ],
  questions: [[{ courseId: 1 }, { name: "questions_course" }], [{ bankId: 1 }, { name: "questions_bank" }]],
  mockAttempts: [
    [{ userId: 1, startedAt: -1 }, { name: "attempts_user_started" }],
    [{ userId: 1, submittedAt: -1 }, { name: "attempts_user_submitted" }],
    [{ courseId: 1 }, { name: "attempts_course" }],
    [{ expiresAt: 1 }, { expireAfterSeconds: 0, name: "mock_attempt_expiry_ttl" }],
  ],
  mockAnswers: [
    [{ attemptId: 1, position: 1 }, { unique: true, name: "answers_attempt_position_unique" }],
    [{ expiresAt: 1 }, { expireAfterSeconds: 0, name: "mock_answer_expiry_ttl" }],
  ],
  favorites: [[{ userId: 1, courseId: 1 }, { unique: true, name: "favorites_user_course_unique" }]],
  courseViews: [[{ userId: 1, courseId: 1 }, { unique: true, name: "views_user_course_unique" }]],
  studyProgress: [[{ userId: 1, courseId: 1 }, { unique: true, name: "study_progress_user_course_unique" }]],
  courseRequests: [[{ userId: 1, createdAt: -1 }, { name: "requests_user_created" }]],
  flaggedQuestions: [
    [{ questionId: 1, userId: 1 }, { unique: true, name: "flagged_question_user_unique" }],
    [{ status: 1, createdAt: -1 }, { name: "flagged_questions_status_created" }],
  ],
  notifications: [[{ userId: 1, createdAt: -1 }, { name: "notifications_user_created" }]],
  adminImports: [[{ courseId: 1, bankId: 1 }, { name: "imports_course_bank" }]],
  aiUsage: [
    [{ userId: 1, day: 1 }, { unique: true, name: "ai_usage_user_day_unique" }],
    [{ expiresAt: 1 }, { expireAfterSeconds: 0, name: "ai_usage_expiry_ttl" }],
  ],
  courseMaterialJobs: [
    [{ courseId: 1, kind: 1 }, { unique: true, name: "course_material_jobs_course_kind_unique" }],
    [{ status: 1, updatedAt: 1 }, { name: "course_material_jobs_status_updated" }],
  ],
  courseMaterialChunks: [
    [{ courseId: 1, kind: 1, sourceUrl: 1, index: 1 }, { unique: true, name: "course_material_chunks_source_index_unique" }],
    [{ text: "text" }, { name: "course_material_chunks_text" }],
  ],
  aiSummaryJobs: [
    [{ courseId: 1 }, { unique: true, name: "ai_summary_jobs_course_unique" }],
    [{ status: 1, updatedAt: 1 }, { name: "ai_summary_jobs_status_updated" }],
  ],
  adminAudits: [[{ createdAt: -1 }, { name: "admin_audit_created" }]],
  semester_results: [[{ user_id: 1, created_at: -1 }, { name: "semester_results_user_created" }]],
};

try {
  await mongoose.connect(uri, { dbName: databaseName });
  for (const [collectionName, collectionIndexes] of Object.entries(indexes)) {
    const collection = mongoose.connection.collection(collectionName);
    for (const [keys, options] of collectionIndexes) {
      await collection.createIndex(keys, options);
    }
  }
  console.log("MongoDB indexes ensured.");
} finally {
  await mongoose.disconnect();
}
