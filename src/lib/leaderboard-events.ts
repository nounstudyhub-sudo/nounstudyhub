import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { connectToDatabase } from "@/db";
import {
  LeaderboardCache,
  LeaderboardEvent,
  LeaderboardNotificationState,
  LeaderboardSnapshot,
  MockAttempt,
  Notification,
  User,
  objectIdOrNull,
} from "@/db/models";
import { createNotification } from "@/lib/notifications";
import { getLeaderboardPeriodRange } from "@/lib/leaderboard-period";
import { formatOrdinalRank } from "@/lib/leaderboard-rank";

type ActivityRow = {
  _id: Types.ObjectId;
  average: number;
  attempts: number;
  courses: Types.ObjectId[];
};

type EventType = "assigned" | "climbed" | "dropped" | "new_first";

function sharedCourseCount(left: Types.ObjectId[], right: Types.ObjectId[]) {
  const rightIds = new Set(right.map(String));
  return left.reduce((count, courseId) => count + (rightIds.has(String(courseId)) ? 1 : 0), 0);
}

function eventCopy(type: EventType, rank: number, change: number, username?: string) {
  if (type === "assigned") {
    return { title: "Your leaderboard has started", message: "Practise more mocks to go higher." };
  }
  if (type === "climbed" && rank === 1) {
    return { title: "You're 1st on your leaderboard", message: "Keep practising to stay on top." };
  }
  if (type === "climbed") {
    const position = change === 1 ? "position" : "positions";
    return { title: `You climbed ${change} ${position}`, message: `You're now ${formatOrdinalRank(rank)}. Attempt more mocks to become 1st.` };
  }
  if (type === "dropped") {
    const position = change === 1 ? "position" : "positions";
    return { title: `You dropped ${change} ${position}`, message: "Attempt more mocks to climb back." };
  }
  return {
    title: `${username ?? "A student"} just got 1st position`,
    message: "Attempt more mocks to challenge them.",
  };
}

async function savePopupEvent(input: {
  eventId: string;
  recipientId: Types.ObjectId;
  type: EventType;
  title: string;
  message: string;
  rank: number;
  change: number | null;
  activityId: string;
}) {
  const result = await LeaderboardEvent.updateOne(
    { eventId: input.eventId, recipientId: input.recipientId },
    {
      $setOnInsert: {
        eventId: input.eventId,
        recipientId: input.recipientId,
        type: input.type,
        title: input.title,
        message: input.message,
        rank: input.rank,
        change: input.change,
        seenAt: null,
        createdAt: new Date(),
      },
    },
    { upsert: true },
  );
  if (!result.upsertedCount || input.type === "dropped") return;

  const now = new Date();
  const cutoff = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  try {
    await LeaderboardNotificationState.updateOne(
      { userId: input.recipientId },
      { $setOnInsert: { userId: input.recipientId, notificationId: null, lastSentAt: new Date(0) } },
      { upsert: true },
    );
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
  }
  const notificationClaim = await LeaderboardNotificationState.updateOne(
    { userId: input.recipientId, lastSentAt: { $lte: cutoff } },
    { $set: { lastSentAt: now, notificationId: null } },
  );
  const notificationFields = {
    title: input.title,
    message: input.message,
    link: "/dashboard/leaderboard",
    meta: { eventId: input.eventId, eventType: input.type, rank: input.rank, activityId: input.activityId },
    isRead: false,
    read: false,
    readAt: null,
    createdAt: now,
  };

  if (notificationClaim.matchedCount) {
    const written = await createNotification("leaderboard-event", {
      recipientType: "student",
      recipientId: input.recipientId,
      type: "leaderboard_event",
      ...notificationFields,
    });
    if (!written) {
      await LeaderboardNotificationState.updateOne(
        { userId: input.recipientId, lastSentAt: now },
        { $set: { lastSentAt: new Date(0), notificationId: null } },
      );
      console.error(`[leaderboard-event] Notification write failed for event ${input.eventId}.`);
      return;
    }
    const notification = await Notification.findOne({
      recipientType: "student",
      recipientId: input.recipientId,
      type: "leaderboard_event",
      "meta.eventId": input.eventId,
    }).select("_id").lean();
    if (notification) {
      await LeaderboardNotificationState.updateOne(
        { userId: input.recipientId, lastSentAt: now },
        { $set: { notificationId: notification._id } },
      );
    }
    return;
  }

  const state = await LeaderboardNotificationState.findOne({ userId: input.recipientId }).select("notificationId").lean();
  let notification = state?.notificationId
    ? await Notification.findById(state.notificationId).select("_id").lean()
    : null;
  if (!notification) {
    notification = await Notification.findOne({
      recipientType: "student",
      recipientId: input.recipientId,
      type: "leaderboard_event",
      createdAt: { $gte: cutoff },
    }).sort({ createdAt: -1 }).select("_id").lean();
  }
  if (notification) {
    await Notification.updateOne({ _id: notification._id }, { $set: notificationFields });
    await LeaderboardNotificationState.updateOne(
      { userId: input.recipientId },
      { $set: { notificationId: notification._id } },
    );
  }
}

async function saveAdminEntryNotification(input: {
  activityId: string;
  userId: Types.ObjectId;
  username: string;
  rank: number;
}) {
  const eventId = `${input.activityId}:admin:${input.userId.toString()}:${input.rank}`;
  if (await Notification.exists({ type: "leaderboard_admin", "meta.eventId": eventId })) return;
  const written = await createNotification("leaderboard-admin-entry", {
    recipientType: "admin",
    recipientId: null,
    type: "leaderboard_admin",
    title: "Student entered the top 30",
    message: `${input.username} entered the top 30 at #${input.rank}.`,
    link: "/admin/leaderboard",
    meta: { eventId, studentId: input.userId.toString(), username: input.username, rank: input.rank },
  });
  if (!written) console.error(`[leaderboard-event] Admin notification write failed for ${eventId}.`);
}

async function refreshAdminLeaderboard(activityId: string, now: Date) {
  const range = getLeaderboardPeriodRange("last30", now);
  const rows = await MockAttempt.aggregate([
    {
      $match: {
        submittedAt: { $gte: range.start, $lte: range.end },
        $or: [{ type: "PAST_QUESTION" }, { type: { $exists: false } }],
      },
    },
    { $group: { _id: "$userId", average: { $avg: "$percentage" }, attempts: { $sum: 1 } } },
    { $match: { attempts: { $gte: 2 } } },
    { $sort: { average: -1 } },
  ]);
  if (!rows.length) return;
  const users = await User.find({ _id: { $in: rows.map((row) => row._id) }, role: "student", isActive: true })
    .select("_id username createdAt")
    .lean();
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  const firstPlaceStudentId = rows[0]._id as Types.ObjectId;
  for (const [index, row] of rows.entries()) {
    const userId = row._id as Types.ObjectId;
    const user = usersById.get(String(userId));
    if (!user) continue;
    const rank = index + 1;
    const previous = await LeaderboardSnapshot.findOne({ userId, cohortKey: "admin" }).lean();
    if (rank <= 30 && (previous?.rank && previous.rank > 30
      || !previous && user.createdAt >= new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000))) {
      await saveAdminEntryNotification({ activityId, userId, username: user.username, rank });
    }
    await LeaderboardSnapshot.updateOne(
      { userId, cohortKey: "admin" },
      { $set: { rank, change: previous ? previous.rank - rank : null, firstPlaceStudentId, computedAt: now } },
      { upsert: true },
    );
  }
}

export async function recomputeLeaderboardsAfterMock(
  studentId: string,
  activityId: string,
  courseThresholdReached: boolean,
) {
  const studentObjectId = objectIdOrNull(studentId);
  if (!studentObjectId) throw new Error("Cannot recompute leaderboard for an invalid student ID.");
  await connectToDatabase();
  const now = new Date();
  await LeaderboardCache.deleteMany({});
  const range = getLeaderboardPeriodRange("last30", now);
  const rows = await MockAttempt.aggregate<ActivityRow>([
    {
      $match: {
        submittedAt: { $gte: range.start, $lte: range.end },
        $or: [{ type: "PAST_QUESTION" }, { type: { $exists: false } }],
      },
    },
    {
      $group: {
        _id: "$userId",
        average: { $avg: "$percentage" },
        attempts: { $sum: 1 },
        courses: { $addToSet: "$courseId" },
      },
    },
    { $match: { attempts: { $gte: 2 } } },
  ]);
  const activeUsers = rows.length
    ? await User.find({ _id: { $in: rows.map((row) => row._id) }, role: "student", isActive: true })
      .select("_id username createdAt")
      .lean()
    : [];
  const activeIds = new Set(activeUsers.map((user) => String(user._id)));
  const userById = new Map(activeUsers.map((user) => [String(user._id), user]));
  const activityRows = rows.filter((row) => activeIds.has(String(row._id)));
  const triggeringRow = activityRows.find((row) => String(row._id) === studentObjectId.toString());

  if (triggeringRow) {
    const allTimeCourses = await MockAttempt.aggregate([
      {
        $match: {
          userId: { $in: activityRows.map((row) => row._id) },
          submittedAt: { $type: "date" },
          $or: [{ type: "PAST_QUESTION" }, { type: { $exists: false } }],
        },
      },
      { $group: { _id: "$userId", courses: { $addToSet: "$courseId" } } },
      { $project: { courseCount: { $size: "$courses" } } },
    ]);
    const courseCountById = new Map(allTimeCourses.map((row) => [String(row._id), Number(row.courseCount)]));
    const affectedRows = activityRows.filter((row) =>
      String(row._id) === studentObjectId.toString()
      || sharedCourseCount(row.courses, triggeringRow.courses) >= 5,
    );
    const existingSnapshots = await LeaderboardSnapshot.find({
      userId: { $in: affectedRows.map((row) => row._id) },
      cohortKey: { $ne: "admin" },
    }).select("userId").lean();
    const studentsWithSnapshots = new Set(existingSnapshots.map((snapshot) => String(snapshot.userId)));

    for (const row of affectedRows) {
      const peers = activityRows
        .filter((candidate) =>
          String(candidate._id) !== String(row._id)
          && sharedCourseCount(candidate.courses, row.courses) >= 5,
        );
      if ((courseCountById.get(String(row._id)) ?? 0) < 5 || peers.length < 3) continue;

      const rank = peers.filter((peer) => Number(peer.average) > Number(row.average)).length + 1;
      const orderForFirst = [...peers, row].sort((left, right) =>
        Number(right.average) - Number(left.average)
        || Number(right.attempts) - Number(left.attempts)
        || (userById.get(String(left._id))?.username ?? "").localeCompare(userById.get(String(right._id))?.username ?? ""),
      );
      const firstPlaceStudentId = orderForFirst[0]._id;
      const cohortMembers = [row._id, ...peers.map((peer) => peer._id)].map(String).sort();
      const cohortKey = createHash("sha256").update(cohortMembers.join(",")).digest("hex");
      const previous = await LeaderboardSnapshot.findOne({
        userId: row._id,
        cohortKey,
      }).sort({ computedAt: -1 }).lean();
      const currentUser = userById.get(String(row._id));
      const activityUser = userById.get(studentObjectId.toString());
      const isActivityStudent = String(row._id) === studentObjectId.toString();

      if (previous && rank < previous.rank) {
        const change = previous.rank - rank;
        const copy = eventCopy("climbed", rank, change);
        await savePopupEvent({
          eventId: `${activityId}:climbed:${row._id.toString()}`,
          recipientId: row._id,
          type: "climbed",
          title: copy.title,
          message: copy.message,
          rank,
          change,
          activityId,
        });
      } else if (previous && rank > previous.rank) {
        const change = rank - previous.rank;
        const copy = eventCopy("dropped", rank, change);
        await savePopupEvent({
          eventId: `${activityId}:dropped:${row._id.toString()}`,
          recipientId: row._id,
          type: "dropped",
          title: copy.title,
          message: copy.message,
          rank,
          change,
          activityId,
        });
      } else if (!previous && !studentsWithSnapshots.has(String(row._id)) && currentUser && (
        isActivityStudent && courseThresholdReached
        || (courseCountById.get(String(row._id)) ?? 0) <= 7
        || currentUser.createdAt >= new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
      )) {
        const copy = eventCopy("assigned", rank, 0);
        await savePopupEvent({
          eventId: `${activityId}:assigned:${row._id.toString()}`,
          recipientId: row._id,
          type: "assigned",
          title: copy.title,
          message: copy.message,
          rank,
          change: null,
          activityId,
        });
      }

      if (isActivityStudent && previous && String(previous.firstPlaceStudentId) !== String(firstPlaceStudentId)
        && String(firstPlaceStudentId) === studentObjectId.toString()) {
        const copy = eventCopy("new_first", 1, 0, activityUser?.username);
        for (const peer of peers) {
          await savePopupEvent({
            eventId: `${activityId}:new_first:${peer._id.toString()}`,
            recipientId: peer._id,
            type: "new_first",
            title: copy.title,
            message: copy.message,
            rank: 1,
            change: null,
            activityId,
          });
        }
      }

      await LeaderboardSnapshot.updateOne(
        { userId: row._id, cohortKey },
        { $set: { rank, change: previous ? previous.rank - rank : null, firstPlaceStudentId, computedAt: now } },
        { upsert: true },
      );
      if (!currentUser) console.error(`[leaderboard-event] Missing active user while saving snapshot for ${row._id}.`);
    }
  }

  await refreshAdminLeaderboard(activityId, now);
}

export async function markLeaderboardEventSeen(studentId: string, eventId: string) {
  const recipientId = objectIdOrNull(studentId);
  if (!recipientId || !eventId.trim()) throw new Error("A valid leaderboard event is required.");
  await connectToDatabase();
  const result = await LeaderboardEvent.updateOne(
    { recipientId, eventId },
    { $set: { seenAt: new Date() } },
  );
  return result.matchedCount > 0;
}
