import { connectToDatabase } from "@/db";
import { CourseRequest, objectIdOrNull, type UserRecord } from "@/db/models";
import { requireUser } from "@/lib/auth";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  let user: UserRecord;
  try {
    user = await requireUser();
  } catch {
    return Response.json({ error: "Please log in." }, { status: 401 });
  }

  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Send your request as JSON." }, { status: 415 });
  }
  try {
    await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const { id } = await context.params;
  const requestId = objectIdOrNull(id);
  if (!requestId) return Response.json({ error: "Request not found." }, { status: 404 });

  try {
    await connectToDatabase();
    const cancelled = await CourseRequest.findOneAndUpdate({
      _id: requestId,
      userId: user._id,
      status: { $in: ["Pending", "pending"] },
    }, {
      $set: { status: "Cancelled", cancelledAt: new Date() },
    }, { new: true }).select("_id").lean();
    if (!cancelled) {
      const existing = await CourseRequest.findById(requestId).select("userId status").lean();
      if (!existing || String(existing.userId) !== String(user._id)) {
        return Response.json({ error: "Request not found." }, { status: 404 });
      }
      return Response.json({ error: "Only pending requests can be cancelled." }, { status: 409 });
    }

    const pendingCount = await CourseRequest.countDocuments({
      status: { $in: ["Pending", "pending"] },
      $or: [{ userId: user._id }, { "supporters.userId": user._id }],
    });
    return Response.json({ ok: true, pendingCount });
  } catch (error) {
    console.error(`[course-request-cancel] delete failed (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not cancel this request." }, { status: 503 });
  }
}
