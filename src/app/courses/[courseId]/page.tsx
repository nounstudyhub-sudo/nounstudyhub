import { redirect } from "next/navigation";
import HomePage from "../../page";
import { getCurrentUser, publicUser } from "@/lib/auth";
import CoursePageClient from "./course-page-client";
import { addStudentCourseState, getCachedStudentCourseOverview } from "@/lib/student-course-overview";
import type { StudentCourseOverview } from "@/lib/student-course-overview-types";

export default async function CoursePage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const [user, overviewResult] = await Promise.all([
    getCurrentUser(),
    getCachedStudentCourseOverview(courseId).then(
      (overview) => ({ overview }),
      (error: unknown) => ({ error }),
    ),
  ]);

  if (user?.role === "student") {
    const student = publicUser(user);
    const overview = "overview" in overviewResult ? overviewResult.overview : null;
    if (!overview) {
      return <HomePage
        key={`course:${courseId}`}
        initialUser={{ ...student, createdAt: new Date(student.createdAt).toISOString() }}
        initialView="course"
        initialCourseCode={courseId}
        initialCourseError={"error" in overviewResult
          ? overviewResult.error instanceof Error
            ? overviewResult.error.message
            : "Could not load this course."
          : "Course not found."}
      />;
    }
    let initialCourseData: StudentCourseOverview | null = null;
    let initialCourseError = "";
    try {
      initialCourseData = await addStudentCourseState(overview, user.id);
    } catch (error) {
      initialCourseError = error instanceof Error ? error.message : "Could not load this course.";
    }
    return <HomePage
      key={`course:${courseId}`}
      initialUser={{ ...student, createdAt: new Date(student.createdAt).toISOString() }}
      initialView="course"
      initialCourseCode={courseId}
      initialCourseData={initialCourseData}
      initialCourseError={initialCourseError}
    />;
  }

  return <CoursePageClient courseId={courseId} />;
}
