import { connectToDatabase } from "@/db";
import { MockAttempt, User } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { getLeaderboardPeriodRange, normalizeLeaderboardPeriod } from "@/lib/leaderboard-period";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    await connectToDatabase();
    const now = new Date();
    const period = normalizeLeaderboardPeriod(new URL(request.url).searchParams.get("period"));
    const range = getLeaderboardPeriodRange(period, now);
    const submittedAt = range.endExclusive
      ? { $gte: range.start, $lt: range.end }
      : { $gte: range.start, $lte: range.end };
    const rows = await MockAttempt.aggregate([
      { $match: { submittedAt, $or: [{ type: "PAST_QUESTION" }, { type: { $exists: false } }] } },
      { $group: { _id: "$userId", average: { $avg: "$percentage" }, attempts: { $sum: 1 } } },
      { $match: { attempts: { $gte: 2 } } },
      { $sort: { average: -1 } },
      { $limit: 30 },
    ]);
    const users = await User.find({ _id: { $in: rows.map((row) => row._id) } }).select("username").lean();
    const usernames = new Map(users.map((user) => [String(user._id), user.username]));
    return Response.json({
      period,
      range: { start: range.start.toISOString(), end: range.end.toISOString(), label: range.label },
      leaderboard: rows.map((row) => ({
        username: usernames.get(String(row._id)) ?? "",
        average: Math.round(row.average),
        attempts: row.attempts,
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[admin-leaderboard] Could not load leaderboard:", error);
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
}
