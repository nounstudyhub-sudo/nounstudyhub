import { connectToDatabase } from "@/db";
import { Module, Summary, SummaryAudit, objectIdOrNull } from "@/db/models";
import { requireAdmin, safeText } from "@/lib/auth";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { await requireAdmin(); } catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
  const unitId = objectIdOrNull((await params).id);
  if (!unitId) return Response.json({ error: "Unit not found." }, { status: 404 });
  let body: { itemId?: unknown; action?: unknown; note?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  if (body.action !== "fixed" && body.action !== "keep") return Response.json({ error: "Choose fixed or keep." }, { status: 400 });
  await connectToDatabase();
  const unit = await Summary.findById(unitId);
  if (!unit) return Response.json({ error: "Unit not found." }, { status: 404 });
  const needsReview = Array.isArray(unit.needsReview) ? unit.needsReview : [];
  const itemId = typeof body.itemId === "string" ? body.itemId : "";
  const remaining = needsReview.filter((item: unknown, index: number) => itemId ? String((item as { id?: unknown }).id ?? index) !== itemId : false);
  await unit.updateOne({ needsReview: remaining, updatedAt: new Date() });
  const moduleDoc = await Module.findById(unit.moduleId).select("courseId").lean();
  await SummaryAudit.create({ courseId: moduleDoc?.courseId, moduleId: unit.moduleId, unitId, action: "resolve_review", actor: "Khalifa", detail: { itemId, action: body.action, note: safeText(body.note, 500) } });
  return Response.json({ resolved: true, needsReview: remaining });
}
