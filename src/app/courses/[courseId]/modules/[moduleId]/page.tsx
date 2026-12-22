import { connectToDatabase } from "@/db";
import { Course, Module, StudyProgress, Summary, idString, objectIdOrNull } from "@/db/models";
import { getCurrentUser } from "@/lib/auth";
import ModulePageClient from "./module-page-client";

export const dynamic = "force-dynamic";

type ModulePageData =
  | { state: "not-found" | "error"; courseHref: string; courseCode: string }
  | {
      state: "ready";
      courseHref: string;
      courseCode: string;
      courseId: string;
      moduleId: string;
      moduleTitle: string;
      moduleNumber: number;
      units: { id: string; title: string; hasContent: boolean }[];
      viewedUnitIds: string[];
      hasUnitProgress: boolean;
      previousModuleId: string | null;
      nextModuleId: string | null;
    };

async function loadModulePageData(courseParam: string, moduleParam: string): Promise<ModulePageData> {
  const courseObjectId = objectIdOrNull(courseParam);
  const moduleObjectId = objectIdOrNull(moduleParam);
  const fallback: ModulePageData = {
    state: "not-found" as const,
    courseHref: "/courses/all",
    courseCode: "",
  };

  if (!courseObjectId) return fallback;

  let courseCode = "";
  let courseHref = "/courses/all";
  try {
    await connectToDatabase();
    const course = await Course.findById(courseObjectId).select("code").lean();
    if (!course) return fallback;
    courseCode = course.code;
    courseHref = `/courses/${idString(course._id)}`;
    if (!moduleObjectId) return { state: "not-found", courseHref, courseCode };

    const [moduleDoc, courseModules, user] = await Promise.all([
      Module.findOne({ _id: moduleObjectId, courseId: courseObjectId, $or: [{ status: "published" }, { status: { $exists: false } }] }).select("title position").lean(),
      Module.find({ courseId: courseObjectId, $or: [{ status: "published" }, { status: { $exists: false } }] }).select("_id title position").sort({ position: 1, createdAt: 1, _id: 1 }).lean(),
      getCurrentUser(),
    ]);

    if (!moduleDoc) {
      return { state: "not-found", courseHref, courseCode };
    }

    const [unitRows, progress] = await Promise.all([
      Summary.find({ moduleId: moduleObjectId, $or: [{ status: "published" }, { status: { $exists: false } }] }).sort({ position: 1, createdAt: 1, _id: 1 }).lean(),
      user?.role === "student"
        ? StudyProgress.findOne({ userId: user.id, courseId: courseObjectId }).select("viewedUnitIds activeUnitId").lean()
        : Promise.resolve(null),
    ]);
    if (!unitRows.length) {
      return { state: "not-found", courseHref, courseCode };
    }
    const units = unitRows.map((unit) => ({
      id: idString(unit._id),
      title: unit.title,
      hasContent: Boolean(unit.content.trim()),
    }));
    const viewedUnitIds = new Set<string>((progress?.viewedUnitIds ?? []).map((id: unknown) => idString(id)));
    if (progress?.activeUnitId) viewedUnitIds.add(idString(progress.activeUnitId));
    const hasUnitProgress = Boolean(progress && viewedUnitIds.size > 0);
    const currentIndex = courseModules.findIndex((item) => idString(item._id) === idString(moduleDoc._id));
    const previousModule = currentIndex > 0 ? courseModules[currentIndex - 1] : null;
    const nextModule = currentIndex >= 0 && currentIndex < courseModules.length - 1 ? courseModules[currentIndex + 1] : null;

    return {
      state: "ready",
      courseHref,
      courseCode,
      courseId: idString(course._id),
      moduleId: idString(moduleDoc._id),
      moduleTitle: moduleDoc.title,
      moduleNumber: currentIndex >= 0 ? currentIndex + 1 : Number(moduleDoc.position ?? 0) + 1,
      units,
      viewedUnitIds: [...viewedUnitIds],
      hasUnitProgress,
      previousModuleId: previousModule ? idString(previousModule._id) : null,
      nextModuleId: nextModule ? idString(nextModule._id) : null,
    };
  } catch (error) {
    console.error(`[module-page] Failed to load module ${moduleParam} (${error instanceof Error ? error.name : "unknown error"}).`);
    return { state: "error", courseHref, courseCode };
  }
}

export default async function ModulePage({
  params,
}: {
  params: Promise<{ courseId: string; moduleId: string }>;
}) {
  const { courseId, moduleId } = await params;
  const pageData = await loadModulePageData(courseId, moduleId);
  return <ModulePageClient {...pageData} />;
}
