import { connectToDatabase } from "@/db";
import { LeaderboardEvent } from "@/db/models";
import { requireUser } from "@/lib/auth";
import { markLeaderboardEventSeen } from "@/lib/leaderboard-events";

const priority: Record<string, number> = {
  new_first: 0,
  climbed: 1,
  assigned: 2,
  dropped: 3,
};

function isUnauthorized(error: unknown) {
  return error instanceof Error && error.message === "UNAUTHORIZED";
}

export async function GET() {
  try {
    const user = await requireUser();
    if (user.role !== "student") return Response.json({ error: "Student access required." }, { status: 403 });
    await connectToDatabase();
    const events = await LeaderboardEvent.find({ recipientId: user._id, seenAt: null })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    events.sort((left, right) =>
      (priority[left.type] ?? 4) - (priority[right.type] ?? 4)
      || left.createdAt.getTime() - right.createdAt.getTime(),
    );
    return Response.json({
      events: events.map((event) => ({
        id: String(event._id),
        eventId: event.eventId,
        type: event.type,
        title: event.title,
        message: event.message,
        rank: event.rank,
        change: event.change,
        createdAt: event.createdAt.toISOString(),
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isUnauthorized(error)) return Response.json({ error: "Please log in." }, { status: 401 });
    console.error("[leaderboard:progress] Could not load rank events:", error);
    return Response.json({ error: "Could not load leaderboard events." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    if (user.role !== "student") return Response.json({ error: "Student access required." }, { status: 403 });
    let payload: unknown;
    try { payload = await request.json(); }
    catch { return Response.json({ error: "Invalid JSON payload." }, { status: 400 }); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)
      || typeof (payload as Record<string, unknown>).eventId !== "string") {
      return Response.json({ error: "A leaderboard event ID is required." }, { status: 400 });
    }
    const seen = await markLeaderboardEventSeen(user._id.toString(), (payload as { eventId: string }).eventId);
    if (!seen) return Response.json({ error: "Leaderboard event not found." }, { status: 404 });
    return Response.json({ success: true });
  } catch (error) {
    if (isUnauthorized(error)) return Response.json({ error: "Please log in." }, { status: 401 });
    console.error("[leaderboard:progress] Could not mark rank event seen:", error);
    return Response.json({ error: "Could not update leaderboard event." }, { status: 500 });
  }
}
