import { notFound } from "next/navigation";
import { connectToDatabase } from "@/db";
import { Course, objectIdOrNull } from "@/db/models";
import AdminDashboardPage from "../../dashboard/page";

export default async function AdminCoursePage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId: rawCourseId } = await params;
  const courseId = objectIdOrNull(rawCourseId);
  if (!courseId) notFound();
  await connectToDatabase();
  const course = await Course.findById(courseId).select("code title description").lean();
  if (!course) notFound();
  return <AdminDashboardPage
    key={`course-detail-${courseId}`}
    initialSection="course-detail"
    courseDetailId={String(course._id)}
    courseCode={course.code}
    initialCourse={{ id: String(course._id), code: course.code, title: course.title, description: course.description ?? "" }}
  />;
}
