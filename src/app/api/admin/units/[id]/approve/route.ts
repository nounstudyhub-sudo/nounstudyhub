import { connectToDatabase } from "@/db";
import { Module, Summary, SummaryAudit, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { await requireAdmin(); } catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
  const unitId = objectIdOrNull((await params).id);
  if (!unitId) return Response.json({ error: "Unit not found." }, { status: 404 });
  await connectToDatabase();
  const unit = await Summary.findById(unitId);
  if (!unit) return Response.json({ error: "Unit not found." }, { status: 404 });
  const blocks = Array.isArray(unit.blocks) ? unit.blocks : [];
  if (!String(unit.title ?? "").trim()) return Response.json({ error: "Unit title is required." }, { status: 400 });
  for (const block of blocks as Array<Record<string, unknown>>) {
    if (block.type === "definitions" && (!Array.isArray(block.items) || block.items.some((item) => !(item as { term?: string; meaning?: string }).term || !(item as { term?: string; meaning?: string }).meaning))) {
      return Response.json({ error: "Each definition needs a term and meaning." }, { status: 400 });
    }
    if (block.type === "table" && (!Array.isArray(block.columns) || block.columns.length < 2 || !Array.isArray(block.rows) || block.rows.length < 1)) {
      return Response.json({ error: "Tables need at least 2 columns and 1 row." }, { status: 400 });
    }
    if (block.type === "image" && !String(block.alt ?? "").trim()) return Response.json({ error: "Images need alt text." }, { status: 400 });
  }
  if (unit.pendingRevision) {
    const revision = unit.pendingRevision as Record<string, unknown>;
    await unit.updateOne({
      title: revision.title ?? unit.title,
      content: revision.content,
      blocks: revision.blocks,
      status: "published",
      approvedAt: new Date(),
      pendingRevision: null,
    });
  } else {
    await unit.updateOne({ status: "published", approvedAt: new Date() });
  }
  const moduleDoc = await Module.findById(unit.moduleId).select("courseId").lean();
  await SummaryAudit.create({ courseId: moduleDoc?.courseId, moduleId: unit.moduleId, unitId, action: "approve", actor: "Khalifa", detail: { title: unit.title } });
  return Response.json({ approved: true });
}
