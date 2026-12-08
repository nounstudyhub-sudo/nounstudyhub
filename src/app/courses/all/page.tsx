import { redirect } from "next/navigation";
import HomePage from "../../page";
import { getCurrentUser, publicUser } from "@/lib/auth";

export default async function AllCoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q } = await searchParams;
  const initialCourseQuery = typeof q === "string" ? q : "";
  const user = await getCurrentUser();
  if (!user) {
    const destination = `/courses/all${initialCourseQuery ? `?q=${encodeURIComponent(initialCourseQuery)}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }

  const student = publicUser(user);
  return (
    <HomePage
      key={initialCourseQuery}
      initialUser={{ ...student, createdAt: new Date(student.createdAt).toISOString() }}
      initialView="courses"
      initialCourseQuery={initialCourseQuery}
    />
  );
}
