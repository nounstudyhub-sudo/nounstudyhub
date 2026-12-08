import { redirect } from "next/navigation";
import HomePage from "../../page";
import { getCurrentUser, publicUser } from "@/lib/auth";

export default async function StudentLeaderboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=%2Fdashboard%2Fleaderboard");
  const student = publicUser(user);
  return <HomePage
    initialUser={{ ...student, createdAt: new Date(student.createdAt).toISOString() }}
    initialView="leaderboard"
  />;
}
