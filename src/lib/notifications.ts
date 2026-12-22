import type { Types } from "mongoose";
import { connectToDatabase } from "@/db";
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
  | "leaderboard_admin"
  | "summary_ready"
  | "summary_added"
  | "ai_failure";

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

export function notifyAdminAiFailure(input: {
  source: "student" | "admin";
  feature: string;
  courseCode?: string;
  providerErrors: { provider: string; error: string }[];
}): void {
  void (async () => {
    try {
      await connectToDatabase();
      const feature = input.feature.trim().slice(0, 64) || "unknown";
      const recentFailure = await Notification.exists({
        recipientType: "admin",
        type: "ai_failure",
        "meta.feature": feature,
        createdAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) },
      });
      if (recentFailure) return;

      const providerErrors = input.providerErrors.slice(0, 5).map(({ provider, error }) => ({
        provider: String(provider).trim().slice(0, 40) || "unknown",
        error: String(error).replace(/\s+/g, " ").trim().slice(0, 180) || "Request failed.",
      }));
      const courseCode = input.courseCode?.replace(/\s+/g, " ").trim().slice(0, 40);
      const featureLabel = feature.replace(/[_-]+/g, " ");
      const providerSummary = providerErrors.length
        ? providerErrors.map(({ provider, error }) => `${provider}: ${error}`).join("; ")
        : "No provider error details were recorded.";
      const message = `${input.source === "student" ? "Student" : "Admin"} ${featureLabel} request failed${courseCode ? ` for ${courseCode}` : ""}. Providers: ${providerSummary}`.slice(0, 900);

      await createNotification("ai-failure", {
        recipientType: "admin",
        recipientId: null,
        type: "ai_failure",
        title: "A recent AI request failed",
        message,
        link: "/admin",
        meta: {
          source: input.source,
          feature,
          courseCode: courseCode || null,
          providerErrors,
        },
      });
    } catch (error) {
      console.error(`[notification-write] source=ai-failure failed (${error instanceof Error ? error.name : "unknown error"}).`);
    }
  })();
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
