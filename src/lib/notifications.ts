import type { Types } from "mongoose";
import { Notification, User } from "@/db/models";

export type NotificationType =
  | "course_requested"
  | "mock_submitted"
  | "question_flagged"
  | "user_joined"
  | "course_added"
  | "request_approved"
  | "request_declined"
  | "flag_reviewed"
  | "motivation"
  | "leaderboard_event"
  | "leaderboard_admin";

export type NotificationInput = {
  recipientType: "student" | "admin";
  recipientId: Types.ObjectId | null;
  type: NotificationType;
  title: string;
  message: string;
  link: string;
  meta?: Record<string, unknown>;
};

export async function createNotification(source: string, input: NotificationInput): Promise<boolean> {
  console.info(
    `[notification-trigger] source=${source} type=${input.type} recipient=${input.recipientType}:${input.recipientId?.toString() ?? "shared"}`,
  );
  try {
    await Notification.create({
      ...input,
      meta: input.meta ?? {},
      isRead: false,
      read: false,
      readAt: null,
    });
    return true;
  } catch (error) {
    console.error(`[notification-write] source=${source} type=${input.type} failed:`, error);
    return false;
  }
}

export async function notifyAllStudents(
  source: string,
  input: Omit<NotificationInput, "recipientType" | "recipientId">,
  excludedRecipientIds: Types.ObjectId[] = [],
): Promise<boolean> {
  console.info(`[notification-trigger] source=${source} type=${input.type} recipient=students`);
  try {
    const filter = {
      role: "student",
      _id: { $nin: excludedRecipientIds },
    };
    const recipientCount = await User.countDocuments(filter);
    if (!recipientCount) return true;

    const commonFields = {
      ...input,
      recipientType: "student" as const,
      meta: input.meta ?? {},
      isRead: false,
      read: false,
      readAt: null,
    };

    if (recipientCount > 5000) {
      await Notification.create({
        ...commonFields,
        recipientId: null,
        meta: {
          ...commonFields.meta,
          excludedRecipientIds,
        },
      });
    } else {
      const students = await User.find(filter).select("_id").lean();
      await Notification.insertMany(students.map((student) => ({
        ...commonFields,
        recipientId: student._id,
      })), { ordered: false });
    }

    console.info(`[notification-write] source=${source} type=${input.type} recipients=${recipientCount}`);
    return true;
  } catch (error) {
    console.error(`[notification-write] source=${source} type=${input.type} fan-out failed:`, error);
    return false;
  }
}
