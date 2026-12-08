import { connectToDatabase } from "@/db";
import { SemesterResult, objectIdOrNull } from "@/db/models";
import { requireUser } from "@/lib/auth";
import { calculateGpaTotals, GpaInputError, gradeForScore, normalizeGpaCourses, type GpaCourse } from "@/lib/gpa";

export const dynamic = "force-dynamic";

function parseSemester(body: unknown) {
  if (!body || typeof body !== "object") throw new GpaInputError("Enter a semester name and at least one valid course.");
  const input = body as { semester_name?: unknown; courses?: unknown };
  const semesterName = typeof input.semester_name === "string" ? input.semester_name.trim() : "";
  if (!semesterName || semesterName.length > 120) {
    throw new GpaInputError("Semester name is required and must be 120 characters or fewer.");
  }

  const courses = normalizeGpaCourses(input.courses);
  const totals = calculateGpaTotals(courses);
  return {
    semester_name: semesterName,
    courses,
    semester_gpa: totals.points / totals.credits,
    total_credits: totals.credits,
    total_points: totals.points,
  };
}

function serializeSemester(row: {
  _id: unknown;
  semester_name: string;
  courses: GpaCourse[];
  created_at: Date;
  updated_at: Date;
}) {
  const courses = row.courses.map((course) => {
    const grade = gradeForScore(course.score);
    if (!grade) throw new Error("A saved GPA course contains an invalid score.");
    return {
      course_code: course.course_code,
      course_title: course.course_title,
      credit_unit: course.credit_unit,
      score: grade.score,
      grade: grade.grade,
      grade_point: grade.gradePoint,
    };
  });
  const totals = calculateGpaTotals(courses);
  return {
    id: String(row._id),
    semester_name: row.semester_name,
    courses,
    semester_gpa: totals.points / totals.credits,
    total_credits: totals.credits,
    total_points: totals.points,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function failureResponse(error: unknown) {
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return Response.json({ error: "Please log in to access your GPA calculator." }, { status: 401 });
  }
  if (error instanceof GpaInputError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  console.error("[gpa-semesters] Request failed:", error);
  return Response.json({ error: "Could not save your semester results. Please try again." }, { status: 500 });
}

export async function GET() {
  try {
    const user = await requireUser();
    await connectToDatabase();
    const rows = await SemesterResult.find({ user_id: user.id }).sort({ created_at: -1 }).lean();
    return Response.json(
      { semesters: rows.map((row) => serializeSemester(row)) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failureResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    await connectToDatabase();
    const body = await request.json().catch(() => null);
    const semester = parseSemester(body);
    const created = await SemesterResult.create({ ...semester, user_id: user.id });
    return Response.json({ semester: serializeSemester(created.toObject()) }, { status: 201 });
  } catch (error) {
    return failureResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser();
    await connectToDatabase();
    const body = await request.json().catch(() => null) as { id?: unknown } | null;
    const id = objectIdOrNull(body?.id);
    if (!id) return Response.json({ error: "Saved semester not found." }, { status: 404 });
    const semester = parseSemester(body);
    const updated = await SemesterResult.findOneAndUpdate(
      { _id: id, user_id: user.id },
      { $set: { ...semester, updated_at: new Date() } },
      { new: true, runValidators: true },
    ).lean();
    if (!updated) return Response.json({ error: "Saved semester not found." }, { status: 404 });
    return Response.json({ semester: serializeSemester(updated) });
  } catch (error) {
    return failureResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser();
    await connectToDatabase();
    const body = await request.json().catch(() => null) as { id?: unknown } | null;
    const id = objectIdOrNull(body?.id);
    if (!id) return Response.json({ error: "Saved semester not found." }, { status: 404 });
    const deleted = await SemesterResult.findOneAndDelete({ _id: id, user_id: user.id }).lean();
    if (!deleted) return Response.json({ error: "Saved semester not found." }, { status: 404 });
    return Response.json({ deleted: true });
  } catch (error) {
    return failureResponse(error);
  }
}
