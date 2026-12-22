import { connectToDatabase } from "@/db";
import { Course, Module, Summary, SummaryBatch, objectIdOrNull, withId } from "@/db/models";
import { requireAdmin, safeText } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    await connectToDatabase();
    const url = new URL(request.url);
    const courseId = objectIdOrNull(url.searchParams.get("course"));
    if (!courseId && !url.searchParams.get("moduleId")) {
      const courses = await Course.find().sort({ code: 1, title: 1 }).lean();
      const courseIds = courses.map((course) => course._id);
      const [modules, units, batches] = await Promise.all([
        Module.find({ courseId: { $in: courseIds } }).lean(),
        Summary.find({ moduleId: { $in: [] } }).lean(),
        SummaryBatch.find({ courseId: { $in: courseIds } }).sort({ createdAt: -1 }).lean(),
      ]);
      const moduleRows = modules as unknown as Array<{ _id: unknown; courseId: unknown; status?: string; source?: string; coverage?: unknown }>;
      const moduleIds = moduleRows.map((module) => module._id);
      const unitRows = await Summary.find({ moduleId: { $in: moduleIds } }).lean() as unknown as Array<{ moduleId: unknown; status?: string; source?: string; blocks?: unknown[]; coverage?: unknown; needsReview?: unknown[] }>;
      const result = courses.map((course) => {
        const id = String(course._id);
        const courseModules = moduleRows.filter((module) => String(module.courseId) === id);
        const courseModuleIds = courseModules.map((module) => String(module._id));
        const courseUnits = unitRows.filter((unit) => courseModuleIds.includes(String(unit.moduleId)));
        const batch = batches.find((item) => String(item.courseId) === id) ?? null;
        const publishedUnits = courseUnits.filter((unit) => unit.status === "published" || !unit.status);
        const draftUnits = courseUnits.filter((unit) => unit.status === "draft");
        const needsReview = courseUnits.reduce((count, unit) => count + (Array.isArray(unit.needsReview) ? unit.needsReview.length : 0), 0);
        const coverageValues = courseUnits.map((unit) => {
          const coverage = unit.coverage as { headingsFound?: number; headingsTotal?: number; termsFound?: number; termsTotal?: number } | null;
          if (!coverage) return null;
          const found = Number(coverage.headingsFound ?? 0) + Number(coverage.termsFound ?? 0);
          const total = Number(coverage.headingsTotal ?? 0) + Number(coverage.termsTotal ?? 0);
          return total ? Math.round((found / total) * 100) : null;
        }).filter((value): value is number => value !== null);
        const averageCoverage = coverageValues.length ? Math.round(coverageValues.reduce((sum, value) => sum + value, 0) / coverageValues.length) : 0;
        let status = "no_summary";
        if (batch?.status === "processing" || batch?.status === "queued") status = "generating";
        else if (batch?.status === "failed") status = "failed";
        else if (batch?.status === "ready_for_review" || draftUnits.length) status = "ready_for_review";
        else if (publishedUnits.length) status = "published";
        const legacy = courseUnits.some((unit) => (!Array.isArray(unit.blocks) || unit.blocks.length === 0) && !unit.status);
        return {
          ...withId(course),
          moduleCount: courseModules.length,
          unitCount: courseUnits.length,
          publishedUnitCount: publishedUnits.length,
          draftUnitCount: draftUnits.length,
          needsReview,
          coverage: averageCoverage,
          status,
          legacy,
          hasMaterialPdf: Boolean(course.materialPdfUrl?.trim()),
          batch,
        };
      });
      return Response.json({ courses: result });
    }
    if (courseId) {
      const [batch, modules, units] = await Promise.all([
        SummaryBatch.findOne({ courseId }).sort({ createdAt: -1 }).lean(),
        Module.find({ courseId }).sort({ position: 1, createdAt: 1 }).lean(),
        Summary.find({ moduleId: { $in: await Module.find({ courseId }).distinct("_id") } }).sort({ position: 1, createdAt: 1, _id: 1 }).lean(),
      ]);
      return Response.json({
        batch,
        modules: modules.map(withId).map((module) => ({ ...module, units: units.filter((unit) => String(unit.moduleId) === String(module.id)).map(withId) })),
      });
    }
    const moduleId = objectIdOrNull(new URL(request.url).searchParams.get("moduleId"));
    if (!moduleId) return Response.json({ summaries: [] });
    const rows = await Summary.find({ moduleId }).sort({ position: 1, createdAt: 1, _id: 1 }).lean();
    return Response.json({ summaries: rows.map(withId) });
  } catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    await connectToDatabase();
    const body = await request.json();
    const moduleId = objectIdOrNull(body.moduleId);
    const title = safeText(body.title, 180);
    const content = safeText(body.content, 50000);
    if (!moduleId || !title) return Response.json({ error: "A module and unit title are required." }, { status: 400 });
    if (!await Module.exists({ _id: moduleId })) return Response.json({ error: "Module not found." }, { status: 404 });
    const summary = await Summary.create({ moduleId, title, content });
    return Response.json({ summary: withId(summary.toObject()) }, { status: 201 });
  } catch { return Response.json({ error: "Could not save unit." }, { status: 500 }); }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin();
    await connectToDatabase();
    const body = await request.json();
    const id = objectIdOrNull(body.id);
    const title = safeText(body.title, 180);
    const content = safeText(body.content, 50000);
    const blocks = Array.isArray(body.blocks) ? body.blocks : null;
    if (!id || !title || (!content && !blocks)) return Response.json({ error: "A unit title and contents are required." }, { status: 400 });
    const update: Record<string, unknown> = { title, updatedAt: new Date() };
    if (content) update.content = content;
    if (blocks) update.blocks = blocks;
    const summary = await Summary.findByIdAndUpdate(id, update, { new: true, runValidators: true }).lean();
    if (!summary) return Response.json({ error: "Unit not found." }, { status: 404 });
    return Response.json({ summary: withId(summary) });
  } catch { return Response.json({ error: "Could not update unit." }, { status: 500 }); }
}

export async function DELETE(request: Request) {
  try {
    await requireAdmin();
    await connectToDatabase();
    const id = objectIdOrNull(new URL(request.url).searchParams.get("id"));
    if (!id) return Response.json({ error: "Unit not found." }, { status: 404 });
    const deleted = await Summary.findByIdAndDelete(id);
    if (!deleted) return Response.json({ error: "Unit not found." }, { status: 404 });
    return Response.json({ deleted: true });
  } catch { return Response.json({ error: "Could not delete unit." }, { status: 500 }); }
}
