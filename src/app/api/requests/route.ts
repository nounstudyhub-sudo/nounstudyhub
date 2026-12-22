import { connectToDatabase } from "@/db";
import { Course, CourseRequest, idString, withId, type UserRecord } from "@/db/models";
import { requireUser } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import {
  canonicalCourseRequestCode,
  courseRequestCodePattern,
  courseRequestTitleMatches,
  isValidCourseRequest,
  isValidCourseRequestTitle,
  normalizeCourseRequestCode,
  normalizeCourseRequestTitle,
} from "@/lib/course-request-validation";

export async function GET() {
  let user: UserRecord;
  try {
    user = await requireUser();
  } catch { return Response.json({ error: "Please log in." }, { status: 401 }); }
  await connectToDatabase();
  const userId = user._id;
  const rows = await CourseRequest.find({
    status: { $in: ["Pending", "pending", "Approved", "approved", "Declined", "declined"] },
    $or: [{ userId }, { "supporters.userId": userId }],
  }).sort({ createdAt: -1 }).lean();
  const missingCourseRows = rows.filter((row) =>
    ["Approved", "approved"].includes(row.status) && !row.courseId && row.courseCode,
  );
  const matchingCourses = missingCourseRows.length
    ? await Course.find({
      $or: [...new Set(missingCourseRows.map((row) => canonicalCourseRequestCode(row.courseCode)))]
        .filter(Boolean)
        .map((code) => ({ code: courseRequestCodePattern(code) })),
    }).select("_id code").lean()
    : [];
  const courseIdByCanonicalCode = new Map(
    matchingCourses.map((course) => [canonicalCourseRequestCode(course.code), idString(course._id)]),
  );
  const requests = rows.map((row) => {
    const { supporters = [], ...request } = row as typeof row & { supporters?: { userId: unknown }[] };
    return {
      ...withId(request),
      courseId: row.courseId ? idString(row.courseId) : courseIdByCanonicalCode.get(canonicalCourseRequestCode(row.courseCode)) ?? null,
      declineReason: row.declineNote
        ? `${row.declineReason ?? ""}: ${row.declineNote}`.trim().replace(/^:\s*/, "")
        : row.declineReason ?? null,
      supportersCount: supporters.length,
      isOwner: idString(row.userId) === idString(userId),
      supportedByMe: supporters.some((supporter: { userId: unknown }) => idString(supporter.userId) === idString(userId)),
    };
  });
  const pendingCount = rows.filter((row) => ["Pending", "pending"].includes(row.status)).length;
  return Response.json({ requests, pendingCount });
}

export async function POST(request: Request) {
  let user: UserRecord;
  try { user = await requireUser(); } catch { return Response.json({ error: "Please log in." }, { status: 401 }); }
  try {
    await connectToDatabase();
    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return Response.json({ error: "Send your request as JSON." }, { status: 415 });
    }
    let body: { courseCode?: unknown; courseTitle?: unknown };
    try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
    const courseCode = normalizeCourseRequestCode(body.courseCode);
    const courseTitle = normalizeCourseRequestTitle(body.courseTitle);
    if (!isValidCourseRequest(courseCode)) {
      return Response.json({ error: "Course code must be 3–12 letters, numbers, or underscores." }, { status: 400 });
    }
    if (!isValidCourseRequestTitle(courseTitle)) {
      return Response.json({ error: "Course title must be between 3 and 120 characters." }, { status: 400 });
    }

    const codePattern = courseRequestCodePattern(courseCode);
    const titleWords = courseTitle.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/);
    const titlePattern = titleWords[0]?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const [codeCourses, titleCourses] = await Promise.all([
      Course.find({ code: codePattern }).select("_id code title").lean(),
      titlePattern ? Course.find({ title: { $regex: titlePattern, $options: "i" } }).select("_id code title").limit(50).lean() : [],
    ]);
    const existingCourse = [...codeCourses, ...titleCourses].find((course) =>
      canonicalCourseRequestCode(course.code) === canonicalCourseRequestCode(courseCode)
      || courseRequestTitleMatches(course.title, courseTitle),
    );
    if (existingCourse) return Response.json({ error: "This course is already in the library." }, { status: 409 });

    const userId = user._id;
    const pendingStatuses = ["Pending", "pending"];
    const [pendingForStudent, recentRows, matchingPending, previousRequests] = await Promise.all([
      CourseRequest.countDocuments({
        status: { $in: pendingStatuses },
        $or: [{ userId }, { "supporters.userId": userId }],
      }),
      CourseRequest.find({
        $or: [
          { userId, createdAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) } },
          { supporters: { $elemMatch: { userId, supportedAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) } } } },
        ],
      })
        .select("userId supporters createdAt")
        .lean(),
      CourseRequest.find({ status: { $in: pendingStatuses }, courseCode: codePattern })
        .select("userId supporters courseCode")
        .lean(),
      CourseRequest.find({ status: { $ne: "Cancelled" }, $or: [{ userId }, { "supporters.userId": userId }] })
        .select("courseCode")
        .lean(),
    ]);
    if (pendingForStudent >= 3) {
      return Response.json({ error: "You can have up to 3 pending course requests at a time. Cancel or wait for one to be reviewed." }, { status: 429 });
    }
    const cutoff = Date.now() - 60 * 60 * 1000;
    const recentSubmissions = recentRows.reduce((count, row) => {
      const ownerSubmission = idString(row.userId) === idString(userId) && new Date(row.createdAt).getTime() >= cutoff ? 1 : 0;
      const supporterSubmissions = row.supporters?.filter((supporter: { userId: unknown; supportedAt?: Date }) =>
        idString(supporter.userId) === idString(userId)
        && new Date(supporter.supportedAt ?? 0).getTime() >= cutoff,
      ).length ?? 0;
      return count + ownerSubmission + supporterSubmissions;
    }, 0);
    if (recentSubmissions >= 5) {
      return Response.json({ error: "You can submit up to 5 course requests per hour. Please try again later." }, { status: 429 });
    }
    const canonicalCode = canonicalCourseRequestCode(courseCode);
    if (previousRequests.some((row) => canonicalCourseRequestCode(row.courseCode) === canonicalCode)) {
      return Response.json({ error: "You already requested this course." }, { status: 409 });
    }
    const duplicate = matchingPending.find((row) => canonicalCourseRequestCode(row.courseCode) === canonicalCode);
    if (duplicate) {
      const requestedByMe = idString(duplicate.userId) === idString(userId)
        || duplicate.supporters?.some((supporter: { userId: unknown }) => idString(supporter.userId) === idString(userId));
      return Response.json({
        error: requestedByMe
          ? "You already have a pending request for this course."
          : "This course already has a pending request. Use the support option instead.",
      }, { status: 409 });
    }

    const requestText = `${courseCode} ${courseTitle}`;
    const created = await CourseRequest.create({ userId, requestText, courseCode, courseTitle });
    await createNotification("course-request", {
      recipientType: "admin",
      recipientId: null,
      type: "course_requested",
      title: "Course requested",
      message: `${user.username} requested ${courseCode} ${courseTitle}`,
      link: `/admin/requested-courses?requestId=${created._id.toString()}`,
      meta: {
        requestId: created._id,
        studentId: userId,
        username: user.username,
        courseCode,
        courseTitle,
      },
    });
    return Response.json({
      request: { ...withId(created.toObject()), supportersCount: 0, isOwner: true, supportedByMe: false },
      pendingCount: pendingForStudent + 1,
    }, { status: 201 });
  } catch (error) {
    console.error(`[course-request] submission failed (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not submit your request." }, { status: 500 });
  }
}
