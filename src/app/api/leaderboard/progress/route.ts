import { connectToDatabase } from "@/db";
import { MockAttempt, User } from "@/db/models";
import { requireUser } from "@/lib/auth";
import { getRankMilestone, type RankMilestoneType } from "@/lib/leaderboard-rank";

type RankProgress = {
  currentRank: number | null;
  lastNotifiedRank: number | null;
  milestone: RankMilestoneType | null;
};

export async function GET() {
  try {
    const user = await requireUser();
    if (user.role !== "student") {
      return Response.json({ currentRank: null, lastNotifiedRank: null, milestone: null } satisfies RankProgress);
    }

    await connectToDatabase();
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const periodFilter = { submittedAt: { $gte: startOfMonth, $lte: now } };
    const pastQuestionFilter = { $or: [{ type: "PAST_QUESTION" }, { type: { $exists: false } }] };
    const myCourseIds = await MockAttempt.distinct("courseId", {
      userId: user._id,
      ...pastQuestionFilter,
      ...periodFilter,
    });
    const [candidateRows, myStatsRows] = await Promise.all([
      MockAttempt.aggregate([
        { $match: { userId: { $ne: user._id }, ...pastQuestionFilter, ...periodFilter } },
        { $group: { _id: "$userId", average: { $avg: "$percentage" }, attempts: { $sum: 1 }, courses: { $addToSet: "$courseId" } } },
        { $match: { attempts: { $gte: 2 } } },
        { $addFields: { shared: { $size: { $setIntersection: ["$courses", myCourseIds] } } } },
      ]),
      MockAttempt.aggregate([
        { $match: { userId: user._id, ...pastQuestionFilter, ...periodFilter } },
        { $group: { _id: null, average: { $avg: "$percentage" }, attempts: { $sum: 1 } } },
      ]),
    ]);

    const myStats = myStatsRows[0] ?? { average: null, attempts: 0 };
    const eligible = Number(myStats.attempts ?? 0) >= 2;
    const eligibleUsers = candidateRows.length
      ? await User.find({
        _id: { $in: candidateRows.map((row) => row._id) },
        role: "student",
        isActive: true,
      }).select("_id").lean()
      : [];
    const eligibleIds = new Set(eligibleUsers.map((candidate) => String(candidate._id)));
    const suitable = candidateRows.filter((row) => eligibleIds.has(String(row._id)) && Number(row.shared) >= 5);
    const currentRank = eligible && suitable.length > 0
      ? suitable.filter((row) => Number(row.average) > Number(myStats.average ?? 0)).length + 1
      : null;

    const profile = await User.findById(user._id).select("lastNotifiedRank").lean();
    const previousRank = typeof profile?.lastNotifiedRank === "number" ? profile.lastNotifiedRank : null;
    if (currentRank === null || currentRank === previousRank) {
      return Response.json({ currentRank, lastNotifiedRank: previousRank, milestone: null } satisfies RankProgress);
    }

    const milestone = getRankMilestone(currentRank, previousRank);
    const rankFilter = previousRank === null
      ? { _id: user._id, $or: [{ lastNotifiedRank: null }, { lastNotifiedRank: { $exists: false } }] }
      : { _id: user._id, lastNotifiedRank: previousRank };
    const updateResult = await User.updateOne(rankFilter, { $set: { lastNotifiedRank: currentRank } });
    if (updateResult.matchedCount !== 1) {
      return Response.json({ currentRank, lastNotifiedRank: previousRank, milestone: null } satisfies RankProgress);
    }
    return Response.json({ currentRank, lastNotifiedRank: currentRank, milestone } satisfies RankProgress);
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") {
      return Response.json({ error: "Please log in." }, { status: 401 });
    }
    console.error(`[leaderboard:progress] Could not evaluate rank (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not check leaderboard progress." }, { status: 500 });
  }
}
