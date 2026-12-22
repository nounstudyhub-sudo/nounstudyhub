import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, CourseRequest, idString, objectIdOrNull, withId } from "@/db/models";
import { requireAdmin, safeText } from "@/lib/auth";
import {
  canonicalCourseRequestCode,
  courseRequestTitleMatches,
  isValidCourseRequest,
  isValidCourseRequestTitle,
  normalizeCourseRequestCode,
  normalizeCourseRequestTitle,
} from "@/lib/course-request-validation";
import { createNotification, notifyAllStudents } from "@/lib/notifications";

const DECLINE_REASONS = [
  "Already in the library",
  "Title is incomplete",
  "Not an NOU course",
  "Other",
] as const;

function requestDetails(row: Record<string, unknown>) {
  const text = typeof row.requestText === "string" ? row.requestText : "";
  const parsed = text.match(/^([A-Za-z0-9_]{3,12})\s+(.+)$/);
  return {
    code: typeof row.courseCode === "string" && row.courseCode.trim() ? row.courseCode.trim() : parsed?.[1] ?? "",
    title: typeof row.courseTitle === "string" && row.courseTitle.trim() ? row.courseTitle.trim() : parsed?.[2] ?? text,
  };
}

export async function GET() {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }

  try {
    await connectToDatabase();
    const [rows, courses] = await Promise.all([
      CourseRequest.find({ status: { $ne: "Cancelled" } })
        .sort({ createdAt: -1 })
        .populate("userId", "username")
        .lean(),
      Course.find({}).select("_id code title").lean(),
    ]);

    const requests = rows.map((row) => {
      const user = row.userId as unknown as { _id?: unknown; username?: string } | null;
      const { supporters = [], ...request } = row;
      const details = requestDetails(request as Record<string, unknown>);
      const requestCodeBase = canonicalCourseRequestCode(details.code);
      const similar = courses.find((course) =>
        (requestCodeBase && canonicalCourseRequestCode(course.code) === requestCodeBase)
        || courseRequestTitleMatches(course.title, details.title),
      );
      return {
        request: {
          ...withId(request),
          userId: user?._id ? idString(user._id) : "",
          codeBase: requestCodeBase,
          similar: similar ? {
            courseId: idString(similar._id),
            code: similar.code,
            title: similar.title,
          } : null,
          supporterCount: 1 + (supporters as { userId: unknown }[]).length,
          createdCourseId: request.courseId ? idString(request.courseId) : null,
          decisionBy: typeof request.decisionBy === "string" ? request.decisionBy : null,
          decisionAt: request.decisionAt ?? null,
          declineReason: request.declineReason ?? null,
          declineNote: request.declineNote ?? null,
        },
        user: {
          id: user?._id ? idString(user._id) : "",
          username: user?.username ?? "Former student",
        },
      };
    });

    return Response.json({ requests });
  } catch (error) {
    console.error(`[admin-requests] Could not load requests (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not load course requests." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  let admin: Awaited<ReturnType<typeof requireAdmin>>;
  try {
    admin = await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Response.json({ error: "Send a JSON object." }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const status = body.status;
  if (status !== "Approved" && status !== "Declined" && status !== "Pending") {
    return Response.json({ error: "Invalid status." }, { status: 400 });
  }
  const requestId = objectIdOrNull(body.id);
  if (!requestId) return Response.json({ error: "Request not found." }, { status: 404 });

  const hasEditedCourse = body.code !== undefined || body.title !== undefined;
  let editedCode = "";
  let editedTitle = "";
  if (status === "Approved" && hasEditedCourse) {
    editedCode = normalizeCourseRequestCode(body.code);
    editedTitle = normalizeCourseRequestTitle(body.title);
    if (!isValidCourseRequest(editedCode)) {
      return Response.json({ error: "Course code must be 3–12 letters, numbers, or underscores." }, { status: 400 });
    }
    if (!isValidCourseRequestTitle(editedTitle)) {
      return Response.json({ error: "Course title must be between 3 and 120 characters." }, { status: 400 });
    }
  }

  const rawReasonCode = typeof body.reasonCode === "string" ? body.reasonCode.trim() : "";
  const note = typeof body.note === "string" ? body.note.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
  const legacyReason = typeof body.declineReason === "string" ? body.declineReason.trim() : "";
  if (status === "Declined" && (!rawReasonCode && !legacyReason)) {
    return Response.json({ error: "Choose a reason before declining this request." }, { status: 400 });
  }
  if (status === "Declined" && rawReasonCode && !DECLINE_REASONS.includes(rawReasonCode as typeof DECLINE_REASONS[number])) {
    return Response.json({ error: "Choose a valid decline reason." }, { status: 400 });
  }
  if (status === "Declined" && note.length > 200) {
    return Response.json({ error: "The note must be 200 characters or fewer." }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const session = await mongoose.startSession();
    const responseRequestState: { value?: Record<string, unknown> } = {};
    let didTransition = false;
    const approvedCourseResult: { value: { code: string; title: string; courseId: string } | null } = { value: null };
    let requesterId: unknown = null;
    let notificationCourseName = "";
    let notificationCode = "";
    let notificationTitle = "";

    try {
      await session.withTransaction(async () => {
        responseRequestState.value = undefined;
        didTransition = false;
        approvedCourseResult.value = null;
        requesterId = null;
        notificationCourseName = "";
        notificationCode = "";
        notificationTitle = "";
        const existing = await CourseRequest.findById(requestId).session(session);
        if (!existing) return;

        if (existing.status.toLowerCase() !== "pending") {
          if (existing.status.toLowerCase() !== status.toLowerCase()) {
            throw new RequestDecisionError("This request has already been resolved.");
          }
          responseRequestState.value = withId(existing.toObject()) as Record<string, unknown>;
          if (status === "Approved" && existing.courseId) {
            const course = await Course.findById(existing.courseId).session(session).lean();
            if (course) approvedCourseResult.value = { code: course.code, title: course.title, courseId: idString(course._id) };
          }
          return;
        }

        const details = requestDetails(existing.toObject() as Record<string, unknown>);
        requesterId = existing.userId;
        notificationCode = status === "Approved" && hasEditedCourse ? editedCode : details.code;
        notificationTitle = status === "Approved" && hasEditedCourse ? editedTitle : details.title;
        notificationCourseName = `${notificationCode} ${notificationTitle}`.trim();

        if (status === "Approved") {
          let createdOrMatchingCourse: { _id: unknown; code: string; title: string } | null = null;
          if (hasEditedCourse) {
            const exactMatch = await Course.findOne({ code: editedCode })
              .collation({ locale: "en", strength: 2 })
              .session(session)
              .lean();
            if (exactMatch) {
              throw new RequestDecisionError(`This code already exists: ${exactMatch.code}`);
            }
            const [created] = await Course.create([{ code: editedCode, title: editedTitle }], { session });
            createdOrMatchingCourse = { _id: created._id, code: created.code, title: created.title };
          } else {
            const code = normalizeCourseRequestCode(details.code);
            const title = normalizeCourseRequestTitle(details.title);
            if (!isValidCourseRequest(code) || !isValidCourseRequestTitle(title)) {
              throw new RequestDecisionError("The requested course details are incomplete or invalid.");
            }
            const matchingCourse = await Course.findOne({
              $or: [{ code }, { title }],
            }).collation({ locale: "en", strength: 2 }).session(session).lean();
            if (matchingCourse) createdOrMatchingCourse = matchingCourse;
            else {
              const [created] = await Course.create([{ code, title }], { session });
              createdOrMatchingCourse = { _id: created._id, code: created.code, title: created.title };
            }
          }
          if (!createdOrMatchingCourse) throw new RequestDecisionError("Could not create or find the course.");
          const createdCourseResult = {
            code: createdOrMatchingCourse.code,
            title: createdOrMatchingCourse.title,
            courseId: idString(createdOrMatchingCourse._id),
          };
          approvedCourseResult.value = createdCourseResult;
          existing.courseId = createdCourseResult.courseId;
          existing.courseCode = createdCourseResult.code;
          existing.courseTitle = createdCourseResult.title;
          existing.requestText = `${createdCourseResult.code} ${createdCourseResult.title}`;
          existing.declineReason = null;
          existing.declineNote = null;
        } else if (status === "Declined") {
          existing.declineReason = rawReasonCode || legacyReason;
          existing.declineNote = rawReasonCode ? note || null : null;
        }

        existing.status = status;
        existing.decisionBy = admin.profile.username || "Admin";
        existing.decisionAt = new Date();
        await existing.save({ session });
        responseRequestState.value = withId(existing.toObject()) as Record<string, unknown>;
        didTransition = true;
      });
    } finally {
      await session.endSession();
    }

    const responseRequest = responseRequestState.value;
    if (!responseRequest) return Response.json({ error: "Request not found." }, { status: 404 });
    const approvedCourse = approvedCourseResult.value;
    if (didTransition && status !== "Pending") {
      const studentId = objectIdOrNull(requesterId);
      const recipientIds = studentId ? [studentId] : [];
      if (!studentId) {
        console.error(`[notification-trigger] source=course-request-decision requestId=${requestId.toString()} has no valid requester id.`);
      }

      const requestCourse = approvedCourse ?? {
        code: safeText(String(responseRequest.courseCode ?? notificationCode), 20),
        title: safeText(String(responseRequest.courseTitle ?? notificationTitle), 160),
      };
      notificationCode = requestCourse.code;
      notificationTitle = requestCourse.title;
      notificationCourseName = `${requestCourse.code} ${requestCourse.title}`.trim()
        || safeText(String(responseRequest.requestText ?? ""), 120);
      const verb = status === "Approved" ? "approved" : "declined";
      const declinedReason = status === "Declined" ? rawReasonCode || legacyReason : "";
      const declinedNote = status === "Declined" && rawReasonCode ? note : "";
      const reasonText = status === "Declined" && declinedReason
        ? ` Reason: ${declinedReason}${declinedNote ? ` — ${declinedNote}` : ""}.`
        : "";
      if (studentId) {
        await createNotification("course-request-decision", {
          recipientType: "student",
          recipientId: studentId,
          type: status === "Approved" ? "request_approved" : "request_declined",
          title: status === "Approved" ? "Course request approved" : "Course request declined",
          message: `${notificationCourseName} has been ${verb}.${reasonText}`,
          link: status === "Approved" && approvedCourse
            ? `/courses/${approvedCourse.courseId}`
            : "/dashboard?view=requests",
          meta: {
            courseCode: notificationCode,
            courseTitle: notificationTitle,
            courseId: approvedCourse?.courseId ?? null,
            requestId,
            ...(status === "Declined" ? { declineReason: declinedReason, declineNote: declinedNote || null } : {}),
          },
        });
      }

      if (status === "Approved" && approvedCourse) {
        await notifyAllStudents("approved-course-added", {
          type: "course_added",
          title: "New course added",
          message: `${notificationCourseName} has been added.`,
          link: `/courses/${approvedCourse.courseId}`,
          meta: {
            courseCode: notificationCode,
            courseTitle: notificationTitle,
            courseId: approvedCourse.courseId,
            requestId,
          },
        }, recipientIds);
      }
    }

    return Response.json({ request: responseRequest, idempotent: !didTransition });
  } catch (error) {
    if (error instanceof RequestDecisionError) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === 11000) {
      return Response.json({ error: "This course code was just added. Refresh requests and try again." }, { status: 409 });
    }
    console.error(`[admin-requests] Could not update request (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not update course request." }, { status: 503 });
  }
}

class RequestDecisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestDecisionError";
  }
}
