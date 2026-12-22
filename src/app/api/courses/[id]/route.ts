import { getCurrentUser } from "@/lib/auth";
import { addStudentCourseState, getCachedStudentCourseOverview } from "@/lib/student-course-overview";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, overview] = await Promise.all([
    getCurrentUser(),
    getCachedStudentCourseOverview(id),
  ]);
  if (!overview) return Response.json({ error: "Course not found." }, { status: 404 });
  return Response.json(await addStudentCourseState(overview, user?.id));
}
