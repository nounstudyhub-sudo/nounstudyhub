import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Module, Summary, SummaryAudit, objectIdOrNull } from "@/db/models";
import { requireAdmin, safeText } from "@/lib/auth";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
  const { id } = await params;
  const moduleId = objectIdOrNull(id);
  if (!moduleId) return Response.json({ error: "Module not found." }, { status: 404 });
  let body: { title?: unknown; position?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  await connectToDatabase();
  const moduleDoc = await Module.findById(moduleId);
  if (!moduleDoc) return Response.json({ error: "Module not found." }, { status: 404 });
  const title = typeof body.title === "string" ? safeText(body.title, 160) : "";
  const position = typeof body.position === "number" && Number.isInteger(body.position) ? body.position : null;
  if (title) moduleDoc.title = title;
  if (position !== null && position >= 0) moduleDoc.position = position;
  await moduleDoc.save();
  await SummaryAudit.create({ courseId: moduleDoc.courseId, moduleId: moduleDoc._id, action: title ? "rename" : "move", actor: "Khalifa", detail: { title: moduleDoc.title, position: moduleDoc.position } });
  return Response.json({ module: moduleDoc.toObject() });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { await requireAdmin(); } catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
  const { id } = await params;
  const moduleId = objectIdOrNull(id);
  if (!moduleId) return Response.json({ error: "Module not found." }, { status: 404 });
  await connectToDatabase();
  const moduleDoc = await Module.findById(moduleId);
  if (!moduleDoc) return Response.json({ error: "Module not found." }, { status: 404 });
  const unitCount = await Summary.countDocuments({ moduleId });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await Summary.deleteMany({ moduleId }, { session });
      await Module.deleteOne({ _id: moduleId }, { session });
      const remaining = await Module.find({ courseId: moduleDoc.courseId }).sort({ position: 1 }).session(session);
      for (const [index, item] of remaining.entries()) await item.updateOne({ position: index }, { session });
      await SummaryAudit.create([{ courseId: moduleDoc.courseId, moduleId, action: "delete", actor: "Khalifa", detail: { title: moduleDoc.title, unitCount } }], { session });
    });
  } finally { await session.endSession(); }
  return Response.json({ deleted: true, unitCount });
}
