import { connectToDatabase } from "@/db";
import { Course, StudyChat } from "@/db/models";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const MAX_MESSAGES = 100;
const MAX_MESSAGE_LENGTH = 12000;

function getCourseCode(courseCode: string) {
  const normalized = courseCode.trim().toUpperCase();
  return /^[A-Z0-9_-]{2,20}$/.test(normalized) ? normalized : null;
}

async function authorizeCourse(courseCode: string) {
  const user = await requireUser();
  const normalizedCode = getCourseCode(courseCode);
  if (!normalizedCode) return { response: Response.json({ error: "A valid course code is required." }, { status: 400 }) };

  await connectToDatabase();
  const course = await Course.findOne({ code: normalizedCode }).select("code").lean();
  if (!course) return { response: Response.json({ error: "Course not found." }, { status: 404 }) };
  return { user, courseCode: course.code };
}

function authError(error: unknown) {
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return Response.json({ error: "Please log in to access your study chat." }, { status: 401 });
  }
  console.error(`[study-assistant] Request failed (${error instanceof Error ? error.name : "unknown error"}).`);
  return Response.json({ error: "Could not access this study chat." }, { status: 500 });
}

export async function GET(_request: Request, { params }: { params: Promise<{ courseCode: string }> }) {
  try {
    const { courseCode } = await params;
    const authorized = await authorizeCourse(courseCode);
    if ("response" in authorized) return authorized.response;

    const chat = await StudyChat.findOne({
      userId: authorized.user.id,
      courseCode: authorized.courseCode,
    }).select("messages").lean<{
      messages: { role: "user" | "assistant"; content: string; createdAt: Date }[];
    }>();
    return Response.json({
      courseCode: authorized.courseCode,
      messages: (chat?.messages ?? []).map((message) => ({
        role: message.role,
        content: message.content,
        createdAt: message.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return authError(error);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ courseCode: string }> }) {
  try {
    const { courseCode } = await params;
    const authorized = await authorizeCourse(courseCode);
    if ("response" in authorized) return authorized.response;

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const userMessage = typeof body?.userMessage === "string" ? body.userMessage.trim() : "";
    const assistantMessage = typeof body?.assistantMessage === "string" ? body.assistantMessage.trim() : "";
    if (!userMessage || userMessage.length > 3000 || !assistantMessage || assistantMessage.length > MAX_MESSAGE_LENGTH) {
      return Response.json({ error: "A valid user prompt and tutor response are required." }, { status: 400 });
    }

    const createdAt = new Date();
    const messages = [
      { role: "user", content: userMessage, createdAt },
      { role: "assistant", content: assistantMessage, createdAt },
    ];
    const filter = { userId: authorized.user.id, courseCode: authorized.courseCode };
    try {
      await StudyChat.findOneAndUpdate(
        filter,
        {
          $push: { messages: { $each: messages, $slice: -MAX_MESSAGES } },
          $set: { updatedAt: createdAt },
          $setOnInsert: filter,
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      await StudyChat.updateOne(filter, {
        $push: { messages: { $each: messages, $slice: -MAX_MESSAGES } },
        $set: { updatedAt: createdAt },
      });
    }

    return Response.json({ saved: true, createdAt: createdAt.toISOString() });
  } catch (error) {
    return authError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ courseCode: string }> }) {
  try {
    const { courseCode } = await params;
    const authorized = await authorizeCourse(courseCode);
    if ("response" in authorized) return authorized.response;

    await StudyChat.deleteOne({
      userId: authorized.user.id,
      courseCode: authorized.courseCode,
    });
    return Response.json({ deleted: true });
  } catch (error) {
    return authError(error);
  }
}
