import { connectToDatabase } from "@/db";
import { Notification, idString, objectIdOrNull } from "@/db/models";
import { requireUser } from "@/lib/auth";

const ADMIN_ONLY_NOTIFICATION_TYPES = [
  "user_joined",
  "mock_submitted",
  "question_flagged",
  "course_requested",
];

type StudentMongoId = NonNullable<ReturnType<typeof objectIdOrNull>>;
type NotificationDocument = {
  _id: unknown;
  type: string;
  title?: string | null;
  message: string;
  link?: string | null;
  meta?: Record<string, unknown> | null;
  isRead?: boolean;
  read?: boolean;
  readAt?: Date | null;
  createdAt: Date;
};

function studentRecipientFilter(studentMongoId: StudentMongoId) {
  return {
    recipientType: "student",
    recipientId: studentMongoId,
    type: { $nin: ADMIN_ONLY_NOTIFICATION_TYPES },
  };
}

function toResponse(document: NotificationDocument, readOverride?: boolean) {
  const isRead = readOverride ?? Boolean(document.isRead || document.read || document.readAt);
  return {
    id: idString(document._id),
    type: document.type,
    title: document.title ?? null,
    message: document.message,
    link: document.link ?? null,
    meta: document.meta ?? {},
    isRead,
    read: isRead,
    readAt: document.readAt ?? null,
    createdAt: document.createdAt,
  };
}

function unreadFilter(studentMongoId: StudentMongoId) {
  return {
    ...studentRecipientFilter(studentMongoId),
    isRead: { $ne: true },
    read: { $ne: true },
    readAt: null,
  };
}

async function unreadCount(studentMongoId: StudentMongoId) {
  return Notification.countDocuments(unreadFilter(studentMongoId));
}

async function loadNotifications(studentMongoId: StudentMongoId) {
  const rows = await Notification.find(studentRecipientFilter(studentMongoId))
    .sort({ createdAt: -1 })
    .limit(50)
    .lean() as unknown as NotificationDocument[];
  return rows.map((row) => toResponse(row));
}

async function markAllRead(studentMongoId: StudentMongoId) {
  await Notification.updateMany(unreadFilter(studentMongoId), {
    $set: { isRead: true, read: true, readAt: new Date() },
  });
  return { unreadCount: await unreadCount(studentMongoId) };
}

async function markOneRead(studentMongoId: StudentMongoId, rawId: unknown) {
  const notificationId = objectIdOrNull(rawId);
  if (!notificationId) return Response.json({ error: "Notification not found." }, { status: 404 });

  const filter = {
    _id: notificationId,
    ...studentRecipientFilter(studentMongoId),
  };
  const notification = await Notification.findOne(filter).lean() as unknown as NotificationDocument | null;
  if (!notification) return Response.json({ error: "Notification not found." }, { status: 404 });

  await Notification.updateOne(filter, {
    $set: { isRead: true, read: true, readAt: new Date() },
  });

  return Response.json({
    notification: toResponse(notification, true),
    unreadCount: await unreadCount(studentMongoId),
  }, { headers: { "Cache-Control": "no-store" } });
}

function authErrorResponse(error: unknown) {
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }
  return null;
}

async function runAuthenticated<T>(work: (studentMongoId: StudentMongoId) => Promise<T>) {
  try {
    const user = await requireUser();
    if (String(user.role).toLowerCase() !== "student") throw new Error("UNAUTHORIZED");
    const studentMongoId = objectIdOrNull(user._id);
    if (!studentMongoId) throw new Error("UNAUTHORIZED");
    await connectToDatabase();
    return await work(studentMongoId);
  } catch (error) {
    const response = authErrorResponse(error);
    if (response) return response;
    console.error("[notifications-api] Request failed:", error);
    return Response.json({ error: "Could not process notifications." }, { status: 503 });
  }
}

export async function GET() {
  return runAuthenticated(async (studentMongoId) => {
    const [notifications, count] = await Promise.all([
      loadNotifications(studentMongoId),
      unreadCount(studentMongoId),
    ]);
    return Response.json({ notifications, unreadCount: count }, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request) {
  return runAuthenticated(async (studentMongoId) => {
    const body = await request.json().catch(() => null) as { action?: unknown; id?: unknown } | null;
    if (body?.action === "mark_all_read") {
      return Response.json(await markAllRead(studentMongoId), { headers: { "Cache-Control": "no-store" } });
    }
    if (body?.id) return markOneRead(studentMongoId, body.id);
    return Response.json({ error: "Choose a notification action." }, { status: 400 });
  });
}

export async function PATCH(request: Request) {
  return runAuthenticated(async (studentMongoId) => {
    const body = await request.json().catch(() => null) as { id?: unknown } | null;
    return markOneRead(studentMongoId, body?.id);
  });
}

export async function DELETE() {
  return runAuthenticated(async (studentMongoId) => {
    const result = await Notification.deleteMany(studentRecipientFilter(studentMongoId));
    return Response.json({ deletedCount: result.deletedCount ?? 0, unreadCount: 0 }, { headers: { "Cache-Control": "no-store" } });
  });
}
