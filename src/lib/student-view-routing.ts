const dashboardQueryViews = [
  "saved",
  "history",
  "requests",
  "study-materials",
  "profile",
  "contact",
  "ai-chat",
  "performance",
  "ai-practice",
] as const;

export type DashboardQueryView = (typeof dashboardQueryViews)[number];
export type StudentView = "dashboard" | "courses" | "leaderboard" | "gpa-calculator" | DashboardQueryView;

export function getDashboardQueryView(value: string | string[] | undefined): StudentView {
  if (typeof value !== "string") return "dashboard";
  return dashboardQueryViews.find((view) => view === value) ?? "dashboard";
}

export function getStudentViewHref(view: string): string | null {
  if (view === "dashboard") return "/dashboard";
  if (view === "courses") return "/courses/all";
  if (view === "leaderboard") return "/dashboard/leaderboard";
  if (view === "gpa-calculator") return "/gpa-calculator";
  if (dashboardQueryViews.some((queryView) => queryView === view)) {
    return `/dashboard?view=${encodeURIComponent(view)}`;
  }
  return null;
}

export function getStudentCourseHref(courseIdentifier: string): string {
  return `/courses/all?course=${encodeURIComponent(courseIdentifier)}`;
}

export function getStudentViewFromLocation(
  pathname: string,
  queryView: string | null,
): StudentView | null {
  const normalizedPathname = pathname.replace(/\/+$/, "") || "/";
  if (normalizedPathname === "/gpa-calculator") return "gpa-calculator";
  if (normalizedPathname === "/courses/all") return "courses";
  if (normalizedPathname === "/dashboard/leaderboard") return "leaderboard";
  if (normalizedPathname === "/dashboard") {
    return getDashboardQueryView(queryView ?? undefined);
  }
  return null;
}
