import { cookies } from "next/headers";
import { connectToDatabase } from "@/db";
import {
  Notification,
  NotificationReadReceipt,
  NotificationReadWatermark,
  idString,
  objectIdOrNull,
} from "@/db/models";
import { requireUser } from "@/lib/auth";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "@/lib/admin-session";

type Recipient = { role: "admin" } | { role: "student"; userId: NonNullable<ReturnType<typeof objectIdOrNull>> };
type NotificationDocument = {
  _id: unknown;
  recipientType?: string;
  recipientId?: unknown;
  userId?: unknown;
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

async function getRecipient(): Promise<Recipient> {
  const cookieStore = await cookies();
  const isAdminSession = await verifyAdminSessionToken(
    cookieStore.get(ADMIN_SESSION_COOKIE)?.value,
    process.env.ADMIN_SESSION_SECRET?.trim(),
  );
  if (isAdminSession) return { role: "admin" };

  const user = await requireUser();
  const userId = objectIdOrNull(user._id);
  if (!userId) throw new Error("UNAUTHORIZED");
  return { role: "student", userId };
}

function isLegacy(document: NotificationDocument) {
  return !document.recipientType;
}

function isBroadcast(document: NotificationDocument) {
  return document.recipientType === "student"
    ? !document.recipientId
    : isLegacy(document) && !document.userId && document.type === "broadcast";
}

function recipientFilter(recipient: Recipient) {
  if (recipient.role === "admin") {
    return {
      $or: [
        { recipientType: "admin", recipientId: null },
        { recipientType: { $exists: false }, userId: null, type: { $in: ["admin", "QUESTION_FLAGGED"] } },
      ],
    };
  }

  return {
    $or: [
      { recipientType: "student", recipientId: recipient.userId },
      {
        recipientType: "student",
        recipientId: null,
        "meta.excludedRecipientIds": { $ne: recipient.userId },
      },
      {
        recipientType: { $exists: false },
        userId: recipient.userId,
        type: { $in: ["student", "flag_resolved"] },
      },
      { recipientType: { $exists: false }, userId: null, type: "broadcast" },
    ],
  };
}

function directFilter(recipient: Recipient) {
  return recipient.role === "admin"
    ? {
      $or: [
        { recipientType: "admin", recipientId: null },
        { recipientType: { $exists: false }, userId: null, type: { $in: ["admin", "QUESTION_FLAGGED"] } },
      ],
    }
    : {
      $or: [
        { recipientType: "student", recipientId: recipient.userId },
        {
          recipientType: { $exists: false },
          userId: recipient.userId,
          type: { $in: ["student", "flag_resolved"] },
        },
      ],
    };
}

function directUnreadFilter(recipient: Recipient) {
    return recipient.role === "admin"
      ? {
        $or: [
          { recipientType: "admin", recipientId: null, isRead: false },
          {
            recipientType: { $exists: false },
            userId: null,
            type: { $in: ["admin", "QUESTION_FLAGGED"] },
            readAt: null,
            read: { $ne: true },
          },
        ],
      }
      : {
        $or: [
          { recipientType: "student", recipientId: recipient.userId, isRead: false },
          {
            recipientType: { $exists: false },
            userId: recipient.userId,
            type: { $in: ["student", "flag_resolved"] },
            readAt: null,
            read: { $ne: true },
          },
        ],
      };
}

function eventType(document: NotificationDocument): string {
  if (!isLegacy(document)) return document.type;
  const message = document.message.toLowerCase();
  if (document.type === "QUESTION_FLAGGED") return "question_flagged";
  if (document.type === "flag_resolved") return "flag_reviewed";
  if (document.type === "broadcast") return "course_added";
  if (document.type === "admin") {
    if (message.includes("requested")) return "course_requested";
    if (message.includes("completed")) return "mock_submitted";
    if (message.includes("registered")) return "user_joined";
  }
  if (document.type === "student") {
    if (message.includes("approved")) return "request_approved";
    if (message.includes("declined")) return "request_declined";
    if (message.includes("added")) return "course_added";
  }
  return document.type;
}

function toResponse(document: NotificationDocument, readOverride?: boolean) {
  const isRead = readOverride ?? Boolean(document.isRead || document.read || document.readAt);
  return {
    id: idString(document._id),
    type: eventType(document),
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

async function getUnreadCount(recipient: Recipient) {
  const directUnread = await Notification.countDocuments({
    ...directUnreadFilter(recipient),
  });
  if (recipient.role === "admin") return directUnread;

  const watermark = await NotificationReadWatermark.findOne({ userId: recipient.userId }).select("readThrough clearedThrough").lean();
  const readThrough = watermark?.readThrough ?? new Date(0);
  const clearedThrough = watermark?.clearedThrough ?? new Date(0);
  const broadcastVisibleAfter = readThrough > clearedThrough ? readThrough : clearedThrough;
  const broadcasts = await Notification.find({
    $or: [
      {
        recipientType: "student",
        recipientId: null,
        isRead: false,
        createdAt: { $gt: broadcastVisibleAfter },
        "meta.excludedRecipientIds": { $ne: recipient.userId },
      },
      {
        recipientType: { $exists: false },
        userId: null,
        type: "broadcast",
        readAt: null,
        read: { $ne: true },
        createdAt: { $gt: broadcastVisibleAfter },
      },
    ],
  }).select("_id").lean();
  if (!broadcasts.length) return directUnread;

  const notificationIds = broadcasts.map((notification) => notification._id);
  const receipts = await NotificationReadReceipt.find({
    userId: recipient.userId,
    notificationId: { $in: notificationIds },
  }).select("notificationId").lean();
  return directUnread + broadcasts.length - new Set(receipts.map((receipt) => idString(receipt.notificationId))).size;
}

async function loadNotifications(recipient: Recipient) {
  const watermark = recipient.role === "student"
    ? await NotificationReadWatermark.findOne({ userId: recipient.userId }).select("readThrough clearedThrough").lean()
    : null;
  const readThrough = watermark?.readThrough ?? new Date(0);
  const clearedThrough = watermark?.clearedThrough ?? new Date(0);
  const broadcastVisibleAfter = clearedThrough;
  const filter = recipient.role === "student"
    ? {
      $or: [
        { recipientType: "student", recipientId: recipient.userId },
        {
          recipientType: "student",
          recipientId: null,
          "meta.excludedRecipientIds": { $ne: recipient.userId },
          createdAt: { $gt: broadcastVisibleAfter },
        },
        {
          recipientType: { $exists: false },
          userId: recipient.userId,
          type: { $in: ["student", "flag_resolved"] },
        },
        { recipientType: { $exists: false }, userId: null, type: "broadcast", createdAt: { $gt: broadcastVisibleAfter } },
      ],
    }
    : recipientFilter(recipient);
  const rows = await Notification.find(filter)
    .sort({ createdAt: -1 })
    .limit(50)
    .lean() as unknown as NotificationDocument[];

  if (recipient.role === "admin") return rows.map((row) => toResponse(row));

  const broadcasts = rows.filter(isBroadcast);
  const receipts = broadcasts.length
    ? await NotificationReadReceipt.find({
      userId: recipient.userId,
      notificationId: { $in: broadcasts.map((notification) => notification._id) },
    }).select("notificationId").lean()
    : [];
  const receiptIds = new Set(receipts.map((receipt) => idString(receipt.notificationId)));

  return rows.map((row) => {
    if (!isBroadcast(row)) return toResponse(row);
    const isRead = Boolean(
      row.isRead
      || row.read
      || row.readAt
      || (row.createdAt <= readThrough)
      || receiptIds.has(idString(row._id)),
    );
    return toResponse(row, isRead);
  });
}

async function markAllRead(recipient: Recipient) {
  const now = new Date();
  await Notification.updateMany(directUnreadFilter(recipient), {
    $set: { isRead: true, read: true, readAt: now },
  });
  if (recipient.role === "student") {
    await NotificationReadWatermark.updateOne(
      { userId: recipient.userId },
      { $max: { readThrough: now }, $setOnInsert: { userId: recipient.userId } },
      { upsert: true },
    );
  }
  return { unreadCount: await getUnreadCount(recipient) };
}

async function clearAll(recipient: Recipient) {
  const result = await Notification.deleteMany(directFilter(recipient));
  if (recipient.role === "student") {
    const now = new Date();
    await NotificationReadWatermark.updateOne(
      { userId: recipient.userId },
      { $max: { readThrough: now, clearedThrough: now }, $setOnInsert: { userId: recipient.userId } },
      { upsert: true },
    );
    await NotificationReadReceipt.deleteMany({ userId: recipient.userId });
  }
  return { deletedCount: result.deletedCount ?? 0, unreadCount: 0 };
}

async function markOneRead(recipient: Recipient, rawId: unknown) {
  const notificationId = objectIdOrNull(rawId);
  if (!notificationId) return Response.json({ error: "Notification not found." }, { status: 404 });

  const notification = await Notification.findOne({
    _id: notificationId,
    ...recipientFilter(recipient),
  }).lean() as unknown as NotificationDocument | null;
  if (!notification) return Response.json({ error: "Notification not found." }, { status: 404 });

  const now = new Date();
  if (recipient.role === "student" && isBroadcast(notification)) {
    await NotificationReadReceipt.updateOne(
      { userId: recipient.userId, notificationId },
      { $setOnInsert: { userId: recipient.userId, notificationId, createdAt: now } },
      { upsert: true },
    );
  } else {
    await Notification.updateOne(
      { _id: notificationId, ...directFilter(recipient) },
      { $set: { isRead: true, read: true, readAt: now } },
    );
  }

  return Response.json({
    notification: toResponse(notification, true),
    unreadCount: await getUnreadCount(recipient),
  }, { headers: { "Cache-Control": "no-store" } });
}

function authErrorResponse(error: unknown) {
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return Response.json({ error: "Authentication required." }, { status: 401 });
  }
  return null;
}

async function runAuthenticated<T>(work: (recipient: Recipient) => Promise<T>) {
  try {
    const recipient = await getRecipient();
    await connectToDatabase();
    return await work(recipient);
  } catch (error) {
    const response = authErrorResponse(error);
    if (response) return response;
    console.error("[notifications-api] Request failed:", error);
    return Response.json({ error: "Could not process notifications." }, { status: 503 });
  }
}

export async function GET() {
  return runAuthenticated(async (recipient) => {
    const [notifications, unreadCount] = await Promise.all([
      loadNotifications(recipient),
      getUnreadCount(recipient),
    ]);
    return Response.json({ notifications, unreadCount }, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request) {
  return runAuthenticated(async (recipient) => {
    const body = await request.json().catch(() => null) as { action?: unknown; id?: unknown } | null;
    if (body?.action === "mark_all_read") {
      return Response.json(await markAllRead(recipient), { headers: { "Cache-Control": "no-store" } });
    }
    if (body?.id) return markOneRead(recipient, body.id);
    return Response.json({ error: "Choose a notification action." }, { status: 400 });
  });
}

export async function PATCH(request: Request) {
  return runAuthenticated(async (recipient) => {
    const body = await request.json().catch(() => null) as { id?: unknown } | null;
    return markOneRead(recipient, body?.id);
  });
}

export async function DELETE() {
  return runAuthenticated(async (recipient) =>
    Response.json(await clearAll(recipient), { headers: { "Cache-Control": "no-store" } }),
  );
}
