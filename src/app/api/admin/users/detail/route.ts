import { Types } from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, Favorite, MockAttempt, User } from "@/db/models";
import { AdminAuthorizationError, requireAdmin } from "@/lib/auth/requireAdmin";

const excludedRoles = ["admin", "super_admin", "content_admin"];

function safeDate(value: unknown) {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function GET(request: Request) {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json({ error: "Admin access required." }, { status: error.status });
    }
    console.error("[admin-user-detail] Could not verify admin session:", error);
    return Response.json({ error: "Could not verify admin session." }, { status: 503 });
  }

  const username = new URL(request.url).searchParams.get("username")?.trim().toLowerCase() ?? "";
  if (!username || username.length > 40) {
    return Response.json({ error: "A valid username is required." }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const user = await User.findOne({ username, role: { $nin: excludedRoles } })
      .select("username email matriculationNumber phoneNumber authProviders isActive createdAt")
      .lean();
    if (!user) return Response.json({ error: "Student not found." }, { status: 404 });

    const [mockStats, savedCourses, recentAttempts] = await Promise.all([
      MockAttempt.aggregate([
        { $match: { userId: user._id, submittedAt: { $ne: null } } },
        { $group: { _id: null, completedMocks: { $sum: 1 }, averageScore: { $avg: "$percentage" } } },
      ]),
      Favorite.countDocuments({ userId: user._id }),
      MockAttempt.find({ userId: user._id, submittedAt: { $ne: null } })
        .select("courseId type percentage submittedAt")
        .sort({ submittedAt: -1 })
        .limit(5)
        .lean(),
    ]);

    const courseIds = [...new Set(recentAttempts.map((attempt) => String(attempt.courseId)))];
    const courses = courseIds.length
      ? await Course.find({ _id: { $in: courseIds.map((id) => new Types.ObjectId(id)) } })
          .select("code title")
          .lean()
      : [];
    const courseById = new Map(courses.map((course) => [String(course._id), course]));
    const methods = new Set<string>();
    if (Array.isArray(user.authProviders)) {
      if (user.authProviders.includes("password") || user.authProviders.includes("email")) methods.add("Password");
      if (user.authProviders.includes("google")) methods.add("Google");
    }
    return Response.json(
      {
        student: {
          username: user.username,
          email: typeof user.email === "string" ? user.email.trim() || null : null,
          matriculationNumber: user.matriculationNumber,
          phoneNumber: typeof user.phoneNumber === "string" ? user.phoneNumber.trim() || null : null,
          isActive: user.isActive !== false,
          createdAt: safeDate(user.createdAt),
          signInMethods: [...methods],
          stats: {
            completedMocks: mockStats[0]?.completedMocks ?? 0,
            averageScore: typeof mockStats[0]?.averageScore === "number"
              ? Math.round(mockStats[0].averageScore * 10) / 10
              : null,
            savedCourses,
          },
          recentActivity: recentAttempts.map((attempt) => {
            const course = courseById.get(String(attempt.courseId));
            const isAiPractice = attempt.type === "AI_PRACTICE";
            return {
              type: isAiPractice ? "AI practice mock" : "Past-question mock",
              description: `${course?.code || "Course"} · ${Math.round(attempt.percentage)}% score`,
              at: safeDate(attempt.submittedAt),
            };
          }),
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[admin-user-detail] Could not load student details:", error);
    return Response.json({ error: "Could not load student details." }, { status: 503 });
  }
}
