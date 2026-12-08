import { redirect } from "next/navigation";
import HomePage from "../../page";
import { getCurrentUser, publicUser } from "@/lib/auth";

export default async function AllCoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; course?: string | string[] }>;
}) {
  const { q, course } = await searchParams;
  const initialCourseQuery = typeof q === "string" ? q : "";
  const initialCourseCode = typeof course === "string" ? course : "";
  const user = await getCurrentUser();
  if (!user) {
    const destinationParams = new URLSearchParams();
    if (initialCourseQuery) destinationParams.set("q", initialCourseQuery);
    if (initialCourseCode) destinationParams.set("course", initialCourseCode);
    const queryString = destinationParams.toString();
    const destination = `/courses/all${queryString ? `?${queryString}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }

  const student = publicUser(user);
  return (
    <HomePage
      key={`${initialCourseQuery}:${initialCourseCode}`}
      initialUser={{ ...student, createdAt: new Date(student.createdAt).toISOString() }}
      initialView="courses"
      initialCourseQuery={initialCourseQuery}
      initialCourseCode={initialCourseCode}
    />
  );
}
