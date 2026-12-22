import { redirect } from "next/navigation";
import HomePage from "../page";
import { getCurrentUser, publicUser } from "@/lib/auth";
import { getDashboardQueryView } from "@/lib/student-view-routing";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[]; course?: string | string[]; topic?: string | string[] }>;
}) {
  const { view, course, topic } = await searchParams;
  const initialView = getDashboardQueryView(view);
  const initialAssistantCourseId = typeof course === "string" ? course : "";
  const initialAiPracticeTopic = typeof topic === "string" ? topic : "";
  const user = await getCurrentUser();
  if (!user) {
    const courseParam = initialView === "ai-chat" && initialAssistantCourseId ? `&course=${encodeURIComponent(initialAssistantCourseId)}` : "";
    const destination = initialView === "dashboard" ? "/dashboard" : `/dashboard?view=${initialView}${courseParam}`;
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }
  const student = publicUser(user);
  return <HomePage
    initialUser={{ ...student, createdAt: new Date(student.createdAt).toISOString() }}
    initialView={initialView}
    initialAssistantCourseId={initialAssistantCourseId}
    initialAiPracticeCourseId={initialAssistantCourseId}
    initialAiPracticeTopic={initialAiPracticeTopic}
  />;
}
