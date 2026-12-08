import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getStudentCourseHref } from "@/lib/student-view-routing";
import CoursePageClient from "./course-page-client";

export default async function CoursePage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const [{ courseId }, user] = await Promise.all([params, getCurrentUser()]);

  if (user?.role === "student") redirect(getStudentCourseHref(courseId));

  return <CoursePageClient courseId={courseId} />;
}
