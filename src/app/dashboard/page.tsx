import { redirect } from "next/navigation";
import HomePage from "../page";
import { getCurrentUser, publicUser } from "@/lib/auth";
import { getDashboardQueryView } from "@/lib/student-view-routing";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const { view } = await searchParams;
  const initialView = getDashboardQueryView(view);
  const user = await getCurrentUser();
  if (!user) {
    const destination = initialView === "dashboard" ? "/dashboard" : `/dashboard?view=${initialView}`;
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }
  const student = publicUser(user);
  return <HomePage
    initialUser={{ ...student, createdAt: new Date(student.createdAt).toISOString() }}
    initialView={initialView}
  />;
}
