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
  await unit.updateOne({ status: "rejected", updatedAt: new Date() });
  const moduleDoc = await Module.findById(unit.moduleId).select("courseId").lean();
  await SummaryAudit.create({ courseId: moduleDoc?.courseId, moduleId: unit.moduleId, unitId, action: "reject", actor: "Khalifa", detail: { title: unit.title } });
  return Response.json({ rejected: true });
}
