import { connectToDatabase } from "@/db";
import { MockAttempt, User } from "@/db/models";
import { requireAdmin } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    await connectToDatabase();
    const requestedPeriod = new URL(request.url).searchParams.get("period");
    const period = requestedPeriod === "last_month" ? "last_month" : "this_month";
    const now = new Date();
    const startOfCurrentMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const startOfLastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const endOfLastMonth = new Date(startOfCurrentMonth.getTime() - 1);
    const dateFilter = period === "last_month"
      ? { $gte: startOfLastMonth, $lte: endOfLastMonth }
      : { $gte: startOfCurrentMonth, $lte: now };
    const rows = await MockAttempt.aggregate([
      { $match: { submittedAt: dateFilter, $or: [{ type: "PAST_QUESTION" }, { type: { $exists: false } }] } },
      { $group: { _id: "$userId", average: { $avg: "$percentage" }, attempts: { $sum: 1 } } },
      { $match: { attempts: { $gte: 2 } } },
      { $sort: { average: -1 } },
      { $limit: 20 },
    ]);
    const users = await User.find({ _id: { $in: rows.map((row) => row._id) } }).select("username").lean();
    const usernames = new Map(users.map((user) => [String(user._id), user.username]));
    return Response.json({ period, leaderboard: rows.map((row) => ({ username: usernames.get(String(row._id)) ?? "", average: Math.round(row.average), attempts: row.attempts })) });
  }
  catch { return Response.json({ error: "Admin access required." }, { status: 401 }); }
}
