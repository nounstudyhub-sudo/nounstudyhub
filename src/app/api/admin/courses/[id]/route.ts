import { connectToDatabase } from "@/db";
import { Course, Module, Question, Summary, objectIdOrNull, withId } from "@/db/models";
import { requireAdmin } from "@/lib/auth";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  try {
    await connectToDatabase();
    const { id } = await params;
    const courseId = objectIdOrNull(id);
    if (!courseId) return Response.json({ error: "Course not found." }, { status: 404 });
    const [course, modules, questionCount] = await Promise.all([
      Course.findById(courseId).lean(),
      Module.find({ courseId }).select("_id").lean(),
      Question.countDocuments({ courseId }),
    ]);
    if (!course) return Response.json({ error: "Course not found." }, { status: 404 });
    const unitCount = await Summary.countDocuments({ moduleId: { $in: modules.map((module) => module._id) } });
    return Response.json({
      course: withId(course),
      counts: { modules: modules.length, units: unitCount, questions: questionCount },
    });
  } catch {
    return Response.json({ error: "Could not load course." }, { status: 503 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }

  try {
    await connectToDatabase();
    const { id } = await params;
    const courseId = objectIdOrNull(id);
    if (!courseId) return Response.json({ error: "Course not found." }, { status: 404 });
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ error: "Send valid course details." }, { status: 400 });
    }
    const input = body as { code?: unknown; title?: unknown };
    const code = typeof input.code === "string" ? input.code.trim().replace(/\s+/g, "").toUpperCase() : "";
    const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim() : "";
    if (!code || code.length > 20 || !title || title.length > 160) {
      return Response.json({ error: "Enter a course code and title." }, { status: 400 });
    }
    const duplicate = await Course.findOne({ _id: { $ne: courseId }, code })
      .collation({ locale: "en", strength: 2 })
      .select("_id code")
      .lean();
    if (duplicate) return Response.json({ error: `Course code ${duplicate.code} is already in use.` }, { status: 409 });
    const course = await Course.findByIdAndUpdate(
      courseId,
      { $set: { code, title } },
      { new: true, runValidators: true },
    ).lean();
    if (!course) return Response.json({ error: "Course not found." }, { status: 404 });
    return Response.json({ course: withId(course) });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) {
      return Response.json({ error: "That course code is already in use." }, { status: 409 });
    }
    console.error(`[admin-course] Could not update course (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not update course." }, { status: 503 });
  }
}
