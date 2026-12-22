import { connectToDatabase } from "@/db";
import { Course, CourseRequest, idString, objectIdOrNull, withId, type UserRecord } from "@/db/models";
import { requireUser } from "@/lib/auth";
import {
  canonicalCourseRequestCode,
  courseRequestCodePattern,
} from "@/lib/course-request-validation";

const pendingStatuses = ["Pending", "pending"];
const actionWindowMs = 60 * 60 * 1000;

async function parseJson(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return { valid: false, status: 415 as const, error: "Send your request as JSON." };
  }
  try {
    await request.json();
    return { valid: true as const };
  } catch {
    return { valid: false as const, status: 400 as const, error: "Invalid JSON." };
  }
}

async function getActionCount(userId: unknown, since: Date) {
  const rows = await CourseRequest.find({
    $or: [
      { userId, createdAt: { $gte: since } },
      { supporters: { $elemMatch: { userId, supportedAt: { $gte: since } } } },
    ],
  }).select("userId supporters createdAt").lean();
  return rows.reduce((count, row) => {
    const ownerAction = idString(row.userId) === idString(userId)
      && new Date(row.createdAt).getTime() >= since.getTime() ? 1 : 0;
    const supportActions = row.supporters?.filter((supporter: { userId: unknown; supportedAt?: Date }) =>
      idString(supporter.userId) === idString(userId)
      && new Date(supporter.supportedAt ?? 0).getTime() >= since.getTime(),
    ).length ?? 0;
    return count + ownerAction + supportActions;
  }, 0);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  let user: UserRecord;
  try {
    user = await requireUser();
  } catch {
    return Response.json({ error: "Please log in." }, { status: 401 });
  }

  const parsedBody = await parseJson(request);
  if (!parsedBody.valid) return Response.json({ error: parsedBody.error }, { status: parsedBody.status });
  const { id } = await context.params;
  const requestId = objectIdOrNull(id);
  if (!requestId) return Response.json({ error: "Request not found." }, { status: 404 });

  try {
    await connectToDatabase();
    const courseRequest = await CourseRequest.findById(requestId).lean();
    if (!courseRequest) return Response.json({ error: "Request not found." }, { status: 404 });
    if (!pendingStatuses.includes(courseRequest.status)) {
      return Response.json({ error: "This request is no longer pending." }, { status: 409 });
    }

    const userId = user._id;
    const alreadyParticipating = idString(courseRequest.userId) === idString(userId)
      || courseRequest.supporters?.some((supporter: { userId: unknown }) => idString(supporter.userId) === idString(userId));
    if (alreadyParticipating) return Response.json({ error: "You already requested this." }, { status: 409 });

    const codePattern = courseRequestCodePattern(courseRequest.courseCode ?? "");
    const existingCourse = await Course.findOne({ code: codePattern }).select("_id code title").lean();
    if (existingCourse && canonicalCourseRequestCode(existingCourse.code) === canonicalCourseRequestCode(courseRequest.courseCode)) {
      return Response.json({ error: "This course is already in the library." }, { status: 409 });
    }

    const linkedRequests = await CourseRequest.find({
      $or: [{ userId }, { "supporters.userId": userId }],
    }).select("_id courseCode").lean();
    if (linkedRequests.some((row) =>
      idString(row._id) !== idString(requestId)
      && canonicalCourseRequestCode(row.courseCode) === canonicalCourseRequestCode(courseRequest.courseCode),
    )) {
      return Response.json({ error: "You already have a request for this course." }, { status: 409 });
    }

    const pendingForStudent = await CourseRequest.countDocuments({
      status: { $in: pendingStatuses },
      $or: [{ userId }, { "supporters.userId": userId }],
    });
    if (pendingForStudent >= 3) {
      return Response.json({ error: "You can have up to 3 pending course requests at a time. Cancel or wait for one to be reviewed." }, { status: 429 });
    }

    const actionCount = await getActionCount(userId, new Date(Date.now() - actionWindowMs));
    if (actionCount >= 5) {
      return Response.json({ error: "You can submit or support up to 5 course requests per hour. Please try again later." }, { status: 429 });
    }

    const updated = await CourseRequest.findOneAndUpdate({
      _id: requestId,
      status: { $in: pendingStatuses },
      userId: { $ne: userId },
      "supporters.userId": { $ne: userId },
    }, {
      $push: { supporters: { userId, supportedAt: new Date() } },
    }, { new: true }).lean();
    if (!updated) {
      const current = await CourseRequest.findById(requestId).select("status userId supporters").lean();
      if (!current) return Response.json({ error: "Request not found." }, { status: 404 });
      if (!pendingStatuses.includes(current.status)) return Response.json({ error: "This request is no longer pending." }, { status: 409 });
      return Response.json({ error: "You already requested this." }, { status: 409 });
    }

    const supporters = updated.supporters ?? [];
    const { supporters: _hiddenSupporters, ...publicRequest } = updated;
    return Response.json({
      request: {
        ...withId(publicRequest),
        supportersCount: supporters.length,
        isOwner: false,
        supportedByMe: true,
      },
      pendingCount: pendingForStudent + 1,
    });
  } catch (error) {
    console.error(`[course-request-support] update failed (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not support this request." }, { status: 503 });
  }
}
