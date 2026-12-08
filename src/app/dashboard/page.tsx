import { redirect } from "next/navigation";
import HomePage from "../page";
import { getCurrentUser, publicUser } from "@/lib/auth";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=%2Fdashboard");
  const student = publicUser(user);
  return <HomePage
    initialUser={{ ...student, createdAt: new Date(student.createdAt).toISOString() }}
    initialView="dashboard"
  />;
}
