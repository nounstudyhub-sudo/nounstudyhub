import { connectToDatabase } from "@/db";
import { Course, Favorite, Module, Question, StudyProgress, idString, withId } from "@/db/models";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const query = ((url.searchParams.get("q") ?? url.searchParams.get("search")) || "").trim();
    await connectToDatabase();
    const filter = query ? { $or: [
      { code: { $regex: escapeRegex(query), $options: "i" } },
      { title: { $regex: escapeRegex(query), $options: "i" } },
    ] } : {};
    const rows = await Course.find(query ? filter : {}).sort({ code: 1 }).lean();
    const user = await getCurrentUser();
    const saved = user ? await Favorite.find({ userId: user.id }).select("courseId createdAt").lean() : [];
    const savedIds = new Set(saved.map((row) => idString(row.courseId)));
    const savedAtByCourse = new Map(saved.map((row) => [idString(row.courseId), row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date(row.createdAt).toISOString()]));
    const progressRows = user ? await StudyProgress.find({ userId: user.id }).select("courseId viewedModuleIds viewedUnitIds").lean() : [];
    const progressByCourse = new Map(progressRows.map((row) => [
      idString(row.courseId),
      {
        viewedModuleIds: (row.viewedModuleIds ?? []).map(idString),
        viewedUnitIds: (row.viewedUnitIds ?? []).map(idString),
      },
    ]));
    const [questionCounts, moduleCounts, questionTypes] = await Promise.all([
      Question.aggregate([{ $group: { _id: "$courseId", count: { $sum: 1 } } }]),
      Module.aggregate([{ $group: { _id: "$courseId", count: { $sum: 1 } } }]),
      Question.find({ courseId: { $in: rows.map((course) => course._id) } })
        .select("courseId questionType optionA optionB")
        .lean(),
    ]);
    const countsByCourse = new Map(questionCounts.map((row) => [idString(row._id), row.count]));
    const modulesByCourse = new Map(moduleCounts.map((row) => [idString(row._id), row.count]));
    const typeCountsByCourse = new Map<string, { mcq: number; fbq: number }>();
    for (const question of questionTypes as unknown as Array<{ courseId: unknown; questionType?: string; optionA?: string | null; optionB?: string | null }>) {
      const courseId = idString(question.courseId);
      const counts = typeCountsByCourse.get(courseId) ?? { mcq: 0, fbq: 0 };
      const isTrueFalse = question.questionType === "TF"
        || question.questionType === "TRUE_FALSE"
        || (/^true$/i.test(question.optionA ?? "") && /^false$/i.test(question.optionB ?? ""));
      if (question.questionType === "FBQ" || (!isTrueFalse && question.questionType !== "TF")) counts.fbq += 1;
      if (!isTrueFalse && question.questionType !== "FBQ" && question.questionType !== "TF" && question.questionType !== "TRUE_FALSE") counts.mcq += 1;
      typeCountsByCourse.set(courseId, counts);
    }
    const courses = rows.map((course) => {
      const { materialPdfUrl, summaryPdfUrl, ...publicCourse } = withId(course);
      const courseId = idString(course._id);
      const typeCounts = typeCountsByCourse.get(courseId) ?? { mcq: 0, fbq: 0 };
      const mixedAvailable = countsByCourse.get(courseId) ?? 0;
      return {
        ...publicCourse,
        questionCount: mixedAvailable,
        mcqAvailable: typeCounts.mcq,
        fbqAvailable: typeCounts.fbq,
        mixedAvailable,
        moduleCount: modulesByCourse.get(courseId) ?? 0,
        favorite: savedIds.has(idString(course._id)),
        savedAt: savedAtByCourse.get(courseId) ?? null,
        viewedModuleIds: progressByCourse.get(courseId)?.viewedModuleIds ?? [],
        viewedUnitIds: progressByCourse.get(courseId)?.viewedUnitIds ?? [],
        hasMaterialPdf: Boolean(materialPdfUrl?.trim()),
        hasSummaryPdf: Boolean(summaryPdfUrl?.trim()),
        isAuthenticated: Boolean(user),
      };
    });
    return Response.json({ courses });
  } catch (error) {
    console.error(`[courses] MongoDB query failed (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({
      courses: [],
      error: "Courses could not be loaded. Please try again.",
    }, { status: 503 });
  }
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
