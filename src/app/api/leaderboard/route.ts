import { createHash } from "node:crypto";
import { connectToDatabase } from "@/db";
import { LeaderboardCache, LeaderboardSnapshot, MockAttempt, User } from "@/db/models";
import { requireUser } from "@/lib/auth";
import { getLeaderboardPeriodRange, normalizeLeaderboardPeriod } from "@/lib/leaderboard-period";

type CachedCandidate = {
  id: string;
  username: string;
  average: number;
  attempts: number;
  shared: number;
};

function isUnauthorized(error: unknown) {
  return error instanceof Error && error.message === "UNAUTHORIZED";
}

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    await connectToDatabase();
    const now = new Date();
    const period = normalizeLeaderboardPeriod(new URL(request.url).searchParams.get("period"));
    const range = getLeaderboardPeriodRange(period, now);
    const dateFilter = range.endExclusive
      ? { submittedAt: { $gte: range.start, $lt: range.end } }
      : { submittedAt: { $gte: range.start, $lte: range.end } };
    const pastQuestionFilter = { $or: [{ type: "PAST_QUESTION" }, { type: { $exists: false } }] };
    const attemptsFilter = { userId: user._id, ...pastQuestionFilter, ...dateFilter };
    const myCourseIds = await MockAttempt.distinct("courseId", attemptsFilter);
    const cohortIds = myCourseIds.map(String).sort();
    const cohortHash = createHash("sha256").update(cohortIds.join(",")).digest("hex");
    const cacheKey = `${period}:${cohortHash}`;
    const [myStatsRows, allTimeCourseIds, cached] = await Promise.all([
      MockAttempt.aggregate([
        { $match: attemptsFilter },
        { $group: { _id: null, average: { $avg: "$percentage" }, attempts: { $sum: 1 }, courses: { $addToSet: "$courseId" } } },
      ]),
      MockAttempt.distinct("courseId", {
        userId: user._id,
        submittedAt: { $type: "date" },
        ...pastQuestionFilter,
      }),
      LeaderboardCache.findOne({ key: cacheKey, expiresAt: { $gt: now } }).lean(),
    ]);

    let candidates: CachedCandidate[] = cached?.payload as CachedCandidate[] | undefined ?? [];
    if (!cached) {
      const candidateRows = await MockAttempt.aggregate([
        { $match: { userId: { $ne: user._id }, ...pastQuestionFilter, ...dateFilter } },
        { $group: { _id: "$userId", average: { $avg: "$percentage" }, attempts: { $sum: 1 }, courses: { $addToSet: "$courseId" } } },
        { $match: { attempts: { $gte: 2 } } },
        { $addFields: { shared: { $size: { $setIntersection: ["$courses", myCourseIds] } } } },
        { $sort: { shared: -1, average: -1, attempts: -1 } },
      ]);
      const activeUsers = candidateRows.length
        ? await User.find({
          _id: { $in: candidateRows.map((row) => row._id) },
          role: "student",
          isActive: true,
        }).select("_id username").lean()
        : [];
      const usernameById = new Map(activeUsers.map((item) => [String(item._id), item.username]));
      candidates = candidateRows
        .filter((row) => usernameById.has(String(row._id)))
        .map((row) => ({
          id: String(row._id),
          username: usernameById.get(String(row._id)) ?? "",
          average: Number(row.average),
          attempts: Number(row.attempts),
          shared: Number(row.shared),
        }));
      await LeaderboardCache.updateOne(
        { key: cacheKey },
        { $set: { payload: candidates, expiresAt: new Date(now.getTime() + 5 * 60 * 1000) } },
        { upsert: true },
      );
    }

    const myStats = myStatsRows[0] ?? { average: null, attempts: 0, courses: [] };
    // Keep the five-shared-course minimum and the existing shared/average/attempt sort order.
    const suitable = candidates.filter((row) => row.shared >= 5);
    const bestShared = candidates[0]?.shared ?? 0;
    const myAttempts = Number(myStats.attempts ?? 0);
    const myAverage = myStats.average === null || myStats.average === undefined ? 0 : Number(myStats.average);
    const myCourseCount = allTimeCourseIds.length;
    const eligible = myAttempts >= 2 && myCourseCount >= 5;
    const ranked = suitable.slice(0, 20).map((row, index) => ({
      id: row.id,
      rank: index + 1,
      username: row.username,
      shared: row.shared,
      average: row.average,
      attempts: row.attempts,
    }));
    const myRank = eligible && suitable.length > 0
      ? suitable.filter((row) => row.average > myAverage).length + 1
      : null;
    const snapshotCohortKey = createHash("sha256")
      .update([String(user._id), ...suitable.map((row) => row.id)].sort().join(","))
      .digest("hex");
    const snapshot = await LeaderboardSnapshot.findOne({
      userId: user._id,
      cohortKey: snapshotCohortKey,
    }).select("change").lean();

    return Response.json({
      period,
      range: { start: range.start.toISOString(), end: range.end.toISOString(), label: range.label },
      rows: ranked,
      forming: myCourseCount < 5,
      groupSize: suitable.length,
      bestShared,
      me: {
        username: user.username,
        average: myAverage,
        attempts: myAttempts,
        rank: myRank,
        rankChange: period === "last30" ? snapshot?.change ?? null : null,
        courses: myCourseCount,
        shared: myCourseIds.length,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isUnauthorized(error)) return Response.json({ error: "Please log in." }, { status: 401 });
    console.error("[leaderboard] Could not load student leaderboard:", error);
    return Response.json({ error: "Could not load leaderboard." }, { status: 500 });
  }
}
