import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Module, Summary, SummaryAudit, objectIdOrNull } from "@/db/models";
import { requireAdmin, safeText } from "@/lib/auth";
import { sanitizeSummaryBlocks } from "@/lib/summary-blocks";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { await requireAdmin(); } catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
  const { id } = await params;
  const unitId = objectIdOrNull(id);
  if (!unitId) return Response.json({ error: "Unit not found." }, { status: 404 });
  let body: { title?: unknown; blocks?: unknown; status?: unknown; position?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  await connectToDatabase();
  const unit = await Summary.findById(unitId);
  if (!unit) return Response.json({ error: "Unit not found." }, { status: 404 });
  const title = typeof body.title === "string" ? safeText(body.title, 180) : "";
  if (!title) return Response.json({ error: "Unit title is required." }, { status: 400 });
  const blocks = Array.isArray(body.blocks) ? sanitizeSummaryBlocks(body.blocks) : null;
  if (blocks) unit.blocks = blocks;
  unit.title = title;
  if (typeof body.position === "number" && Number.isInteger(body.position) && body.position >= 0) unit.position = body.position;
  unit.updatedAt = new Date();
  await unit.save();
  await SummaryAudit.create({ courseId: (await Module.findById(unit.moduleId).select("courseId").lean())?.courseId, moduleId: unit.moduleId, unitId: unit._id, action: "rename", actor: "Khalifa", detail: { title } });
  return Response.json({ unit: unit.toObject() });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { await requireAdmin(); } catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
  const { id } = await params;
  const unitId = objectIdOrNull(id);
  if (!unitId) return Response.json({ error: "Unit not found." }, { status: 404 });
  await connectToDatabase();
  const unit = await Summary.findById(unitId);
  if (!unit) return Response.json({ error: "Unit not found." }, { status: 404 });
  const moduleDoc = await Module.findById(unit.moduleId).select("courseId").lean();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await Summary.deleteOne({ _id: unitId }, { session });
      await SummaryAudit.create([{ courseId: moduleDoc?.courseId, moduleId: unit.moduleId, unitId, action: "delete", actor: "Khalifa", detail: { title: unit.title } }], { session });
    });
  } finally { await session.endSession(); }
  return Response.json({ deleted: true });
}
