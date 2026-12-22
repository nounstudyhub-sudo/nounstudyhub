import { connectToDatabase } from "@/db";
import { AdminImport, Course, CourseRequest, FlaggedQuestion, MockAttempt, Question, User, idString, withId } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { AdminAuthorizationError } from "@/lib/auth/requireAdmin";

export async function GET() {
  try {
    await requireAdmin();
    await connectToDatabase();
    const pendingFlagStatuses = ["pending", "raw_student_flag", "ready_for_approval"];
    const [userCount, courseCount, questionCount, attemptCount, pendingCount, pendingFlagCount, pendingAiAuditCount, recentUserRows, importRows, pendingRequestRows, resolvedRequestRows] = await Promise.all([
      User.countDocuments({ role: "student" }),
      Course.countDocuments(),
      Question.countDocuments(),
      MockAttempt.countDocuments(),
      CourseRequest.countDocuments({ status: "Pending" }),
      FlaggedQuestion.countDocuments({ status: { $in: pendingFlagStatuses } }),
      FlaggedQuestion.countDocuments({ status: { $in: pendingFlagStatuses }, origin: "AI_ANALYZED" }),
      User.find({ role: "student" }).sort({ createdAt: -1 }).limit(5).lean(),
      AdminImport.find().sort({ createdAt: -1 }).limit(5).populate("courseId").populate("bankId").lean(),
      CourseRequest.find({ status: "Pending" }).sort({ createdAt: -1 }).limit(3).populate("userId", "username").lean(),
      CourseRequest.find({ status: { $in: ["Approved", "Declined"] } }).sort({ createdAt: -1 }).limit(3).populate("userId", "username").lean(),
    ]);
    const requestRows = [...pendingRequestRows, ...resolvedRequestRows];
    const recentUsers = recentUserRows.map(withId);
    const imports = importRows.map((row) => {
      const course = row.courseId as unknown as { _id: unknown };
      const bank = row.bankId as unknown as { _id: unknown };
      return { import: { ...withId(row), courseId: idString(course._id), bankId: idString(bank._id) }, course: withId(course), bank: withId(bank) };
    });
    const requests = requestRows.map((row) => {
      const user = row.userId as unknown as { _id: unknown };
      const { supporters = [], ...request } = row;
      return {
        request: {
          ...withId(request),
          userId: idString(user._id),
          supportersCount: supporters.length,
        },
        user: withId(user),
      };
    });
    return Response.json({
      stats: {
        users: userCount,
        courses: courseCount,
        questions: questionCount,
        attempts: attemptCount,
        pending: pendingCount,
        flaggedPending: pendingFlagCount,
        flaggedAiAudit: pendingAiAuditCount,
        flaggedStudentReport: Math.max(0, pendingFlagCount - pendingAiAuditCount),
      },
      recentUsers,
      imports,
      requests,
    });
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json({ error: "Admin access required." }, { status: error.status });
    }
    console.error(`[admin-dashboard] Could not load dashboard data: ${error instanceof Error ? error.name : "unknown error"}`);
    return Response.json({ error: "Could not load dashboard data." }, { status: 503 });
  }
}
