import { connectToDatabase } from "@/db";
import { Course, Module, StudyProgress, Summary, idString, objectIdOrNull, withId } from "@/db/models";
import { getCurrentUser } from "@/lib/auth";
import { legacyUnitBlocks, sanitizeSummaryBlocks } from "@/lib/summary-blocks";
import UnitPageClient from "./unit-page-client";

export const dynamic = "force-dynamic";

export default async function UnitPage({
  params,
}: {
  params: Promise<{ courseId: string; moduleId: string; unitId: string }>;
}) {
  const { courseId, moduleId, unitId } = await params;
  const courseObjectId = objectIdOrNull(courseId);
  const moduleObjectId = objectIdOrNull(moduleId);
  const unitObjectId = objectIdOrNull(unitId);
  if (!courseObjectId || !moduleObjectId || !unitObjectId) {
    return <UnitPageClient state="not-found" courseHref="/courses/all" />;
  }

  await connectToDatabase();
  const [course, moduleDoc, allUnits, user] = await Promise.all([
    Course.findById(courseObjectId).select("code title").lean(),
    Module.findOne({ _id: moduleObjectId, courseId: courseObjectId, $or: [{ status: "published" }, { status: { $exists: false } }] }).lean(),
    Summary.find({ moduleId: moduleObjectId, $or: [{ status: "published" }, { status: { $exists: false } }] }).sort({ position: 1, createdAt: 1, _id: 1 }).lean(),
    getCurrentUser(),
  ]);
  if (!course || !moduleDoc) return <UnitPageClient state="not-found" courseHref={`/courses/${courseId}`} />;
  const unitData = allUnits.find((unit) => String(unit._id) === String(unitObjectId));
  if (!unitData) return <UnitPageClient state="not-found" courseHref={`/courses/${courseId}/modules/${moduleId}`} />;

  const safeUnit = withId(unitData);
  const unitIndex = allUnits.findIndex((unit) => String(unit._id) === String(unitObjectId));
  const previousUnit = unitIndex > 0 ? withId(allUnits[unitIndex - 1]) : null;
  const nextUnit = unitIndex < allUnits.length - 1 ? withId(allUnits[unitIndex + 1]) : null;
  const progress = user?.role === "student"
    ? await StudyProgress.findOne({ userId: user.id, courseId: courseObjectId }).select("viewedUnitIds activeUnitId").lean()
    : null;
  const viewed = new Set((progress?.viewedUnitIds ?? []).map(idString));
  if (progress?.activeUnitId) viewed.add(idString(progress.activeUnitId));
  const readCount = allUnits.filter((unit) => viewed.has(idString(unit._id))).length;
  const blocks = Array.isArray(safeUnit.blocks) && safeUnit.blocks.length
    ? sanitizeSummaryBlocks(safeUnit.blocks)
    : legacyUnitBlocks(safeUnit.content);

  return <UnitPageClient
    state="ready"
    courseId={idString(course._id)}
    courseCode={course.code}
    moduleId={idString(moduleDoc._id)}
    moduleTitle={moduleDoc.title}
    unitId={safeUnit.id}
    unitTitle={safeUnit.title}
    unitNumber={unitIndex + 1}
    unitCount={allUnits.length}
    blocks={blocks}
    previousUnitId={previousUnit?.id ?? null}
    nextUnitId={nextUnit?.id ?? null}
    readCount={readCount}
    isRead={viewed.has(safeUnit.id)}
  />;
}
import "katex/dist/katex.min.css";
