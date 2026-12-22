import "server-only";

import type { Types } from "mongoose";
import { unstable_cache } from "next/cache";
import { connectToDatabase } from "@/db";
import { Course, Favorite, Module, Question, QuestionBank, StudyProgress, Summary, idString, objectIdOrNull } from "@/db/models";
import type { StudentCourseOverview } from "@/lib/student-course-overview-types";

type PublicCourseOverview = Omit<StudentCourseOverview, "progress">;

function findCourseById(courseId: Types.ObjectId) {
  return Course.findById(courseId).lean();
}

function findCourseByCode(code: string) {
  return Course.findOne({ code: code.trim().toUpperCase() }).lean();
}

function findCourseRows(courseId: Types.ObjectId) {
  return Promise.all([
    QuestionBank.find({ courseId }).sort({ year: 1 }).lean(),
    Module.find({
      courseId,
      status: { $ne: "rejected" },
      $or: [{ status: "published" }, { status: { $exists: false } }],
    }).sort({ position: 1 }).lean(),
    Question.aggregate([
      { $match: { courseId } },
      { $group: { _id: "$bankId", count: { $sum: 1 } } },
    ]),
  ]);
}

type CourseRecord = NonNullable<Awaited<ReturnType<typeof findCourseById>>>;
type CourseRows = Awaited<ReturnType<typeof findCourseRows>>;

const getCachedPublicCourseOverview = unstable_cache(
  async (identifier: string): Promise<PublicCourseOverview | null> => {
    await connectToDatabase();
    const requestedCourseId = objectIdOrNull(identifier);
    let course: CourseRecord;
    let courseRows: CourseRows;
    if (requestedCourseId) {
      const [courseResult, rows] = await Promise.all([
        findCourseById(requestedCourseId),
        findCourseRows(requestedCourseId),
      ]);
      if (!courseResult) return null;
      course = courseResult;
      courseRows = rows;
    } else {
      const courseResult = await findCourseByCode(identifier);
      if (!courseResult) return null;
      course = courseResult;
      courseRows = await findCourseRows(course._id);
    }
    const courseId = course._id;
    const [bankRows, moduleRows, bankCounts] = courseRows;

    const summaryRows = moduleRows.length
      ? await Summary.find({
        moduleId: { $in: moduleRows.map((module) => module._id) },
        $or: [{ status: "published" }, { status: { $exists: false } }],
      }).sort({ position: 1, createdAt: 1, _id: 1 }).lean()
      : [];
    const summariesByModule = new Map<string, { id: string; title: string; content: string }[]>();
    for (const summary of summaryRows) {
      const key = String(summary.moduleId);
      const summaries = summariesByModule.get(key) ?? [];
      summaries.push({
        id: idString(summary._id),
        title: summary.title,
        content: summary.content,
      });
      summariesByModule.set(key, summaries);
    }

    const countByBank = new Map(bankCounts.map((row) => [String(row._id), row.count]));
    const banks = bankRows.map((bank) => ({
      id: idString(bank._id),
      year: bank.year,
      name: bank.name,
      source: bank.source,
      questionCount: countByBank.get(String(bank._id)) ?? 0,
    }));
    const modules = moduleRows
      .map((module) => ({
        id: idString(module._id),
        title: module.title,
        units: summariesByModule.get(String(module._id)) ?? [],
      }))
      .filter((module) => module.units.length > 0);
    const questionCount = bankCounts.reduce((total, row) => total + row.count, 0);

    return {
      course: {
        id: idString(course._id),
        code: course.code,
        title: course.title,
        description: course.description ?? "",
        questionCount,
        favorite: false,
        materialPdfUrl: course.materialPdfUrl,
        summaryPdfUrl: course.summaryPdfUrl,
        hasMaterialPdf: Boolean(course.materialPdfUrl?.trim()),
        hasSummaryPdf: Boolean(course.summaryPdfUrl?.trim()),
        isAuthenticated: false,
      },
      banks,
      modules,
    };
  },
  ["student-course-overview-v1"],
  { revalidate: 60 },
);

export async function getCachedStudentCourseOverview(identifier: string) {
  return getCachedPublicCourseOverview(identifier);
}

export async function addStudentCourseState(
  overview: PublicCourseOverview,
  userId?: string | null,
): Promise<StudentCourseOverview> {
  if (!userId) return { ...overview, progress: null };

  await connectToDatabase();
  const [favorite, progress] = await Promise.all([
    Favorite.exists({ userId, courseId: overview.course.id }),
    StudyProgress.findOne({ userId, courseId: overview.course.id })
      .select("activeModuleId activeUnitId viewedModuleIds viewedUnitIds")
      .lean(),
  ]);
  return {
    ...overview,
    course: { ...overview.course, favorite: Boolean(favorite), isAuthenticated: true },
    progress: progress ? {
      activeModuleId: progress.activeModuleId ? idString(progress.activeModuleId) : null,
      activeUnitId: progress.activeUnitId ? idString(progress.activeUnitId) : null,
      viewedModuleIds: progress.viewedModuleIds.map(idString),
      viewedUnitIds: progress.viewedUnitIds.map(idString),
    } : null,
  };
}
