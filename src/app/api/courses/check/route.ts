import { connectToDatabase } from "@/db";
import { Course, CourseRequest, idString, type UserRecord } from "@/db/models";
import { requireUser } from "@/lib/auth";
import {
  canonicalCourseRequestCode,
  courseRequestCodePattern,
  courseRequestTitleMatches,
  normalizeCourseRequestCode,
  normalizeCourseRequestTitle,
} from "@/lib/course-request-validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let user: UserRecord;
  try {
    user = await requireUser();
  } catch {
    return Response.json({ error: "Please log in." }, { status: 401 });
  }

  const search = new URL(request.url).searchParams;
  const code = normalizeCourseRequestCode(search.get("code"));
  const title = normalizeCourseRequestTitle(search.get("title"));

  try {
    await connectToDatabase();
    const codePattern = /^(?=.*[A-Z0-9])[A-Z0-9_]{3,12}$/.test(code) ? courseRequestCodePattern(code) : null;
    const titleToken = title.split(" ")[0] ?? "";
    const escapedTitleToken = titleToken.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const [codeCourses, titleCourses] = await Promise.all([
      codePattern
        ? Course.find({ code: codePattern }).select("_id code title").limit(20).lean()
        : [],
      titleToken.length >= 3
        ? Course.find({ title: { $regex: escapedTitleToken, $options: "i" } }).select("_id code title").limit(50).lean()
        : [],
    ]);

    const existing = [...codeCourses, ...titleCourses].find((course) =>
      (code && canonicalCourseRequestCode(course.code) === canonicalCourseRequestCode(code))
      || (title && courseRequestTitleMatches(course.title, title)),
    );

    let pending: { requestId: string; count: number; requestedByMe: boolean; code: string; title: string } | null = null;
    if (codePattern) {
      const candidates = await CourseRequest.find({
        status: { $in: ["Pending", "pending"] },
        courseCode: codePattern,
      }).sort({ createdAt: -1 }).select("_id userId supporters courseCode courseTitle").lean();
      const match = candidates.find((candidate) =>
        canonicalCourseRequestCode(candidate.courseCode) === canonicalCourseRequestCode(code),
      );
      if (match) {
        const supporters = match.supporters ?? [];
        pending = {
          requestId: match._id.toString(),
          count: 1 + supporters.length,
          requestedByMe: idString(match.userId) === idString(user._id)
            || supporters.some((supporter: { userId: unknown }) => idString(supporter.userId) === idString(user._id)),
          code: match.courseCode,
          title: match.courseTitle,
        };
      }
    }

    return Response.json({
      existing: existing ? { id: idString(existing._id), code: existing.code, title: existing.title } : null,
      pending,
    });
  } catch (error) {
    console.error(`[course-check] lookup failed (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not check the course library." }, { status: 503 });
  }
}
