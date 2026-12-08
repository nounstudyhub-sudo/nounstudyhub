import { connectToDatabase } from "@/db";
import { Notification, idString, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { AdminAuthorizationError } from "@/lib/auth/requireAdmin";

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

function unreadFilter() {
  return {
    recipientType: "admin",
    isRead: { $ne: true },
    read: { $ne: true },
    readAt: null,
  };
}

async function unreadCount() {
  return Notification.countDocuments(unreadFilter());
}

async function markAllRead() {
  await Notification.updateMany(unreadFilter(), {
    $set: { isRead: true, read: true, readAt: new Date() },
  });
  return { unreadCount: await unreadCount() };
}

async function markOneRead(rawId: unknown) {
  const notificationId = objectIdOrNull(rawId);
  if (!notificationId) return Response.json({ error: "Notification not found." }, { status: 404 });

  const filter = { _id: notificationId, recipientType: "admin" };
  const notification = await Notification.findOne(filter).lean() as unknown as NotificationDocument | null;
  if (!notification) return Response.json({ error: "Notification not found." }, { status: 404 });

  await Notification.updateOne(filter, {
    $set: { isRead: true, read: true, readAt: new Date() },
  });

  return Response.json({
    notification: toResponse(notification, true),
    unreadCount: await unreadCount(),
  }, { headers: { "Cache-Control": "no-store" } });
}

async function runAdmin<T>(work: () => Promise<T>) {
  try {
    await requireAdmin();
    await connectToDatabase();
    return await work();
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json({ error: "Admin access required." }, { status: error.status });
    }
    console.error("[admin-notifications-api] Request failed:", error);
    return Response.json({ error: "Could not process admin notifications." }, { status: 503 });
  }
}

export async function GET() {
  return runAdmin(async () => {
    const [rows, count] = await Promise.all([
      Notification.find({ recipientType: "admin" }).sort({ createdAt: -1 }).limit(50).lean(),
      unreadCount(),
    ]);
    const notifications = (rows as unknown as NotificationDocument[]).map((row) => toResponse(row));
    return Response.json({ notifications, unreadCount: count }, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request) {
  return runAdmin(async () => {
    const body = await request.json().catch(() => null) as { action?: unknown; id?: unknown } | null;
    if (body?.action === "mark_all_read") {
      return Response.json(await markAllRead(), { headers: { "Cache-Control": "no-store" } });
    }
    if (body?.id) return markOneRead(body.id);
    return Response.json({ error: "Choose a notification action." }, { status: 400 });
  });
}

export async function PATCH(request: Request) {
  return runAdmin(async () => {
    const body = await request.json().catch(() => null) as { id?: unknown } | null;
    return markOneRead(body?.id);
  });
}

export async function DELETE() {
  return runAdmin(async () => {
    const result = await Notification.deleteMany({ recipientType: "admin" });
    return Response.json({ deletedCount: result.deletedCount ?? 0, unreadCount: 0 }, { headers: { "Cache-Control": "no-store" } });
  });
}
