import { Types } from "mongoose";
import { connectToDatabase } from "@/db";
import { MockAttempt, User } from "@/db/models";
import { AdminAuthorizationError, requireAdmin } from "@/lib/auth/requireAdmin";
import {
  adminUserSortOrder,
  buildAdminUserFilter,
  isAdminUserFilter,
  isAdminUserSort,
  type AdminUserFilter,
  type AdminUserSort,
} from "@/lib/admin-users";
import { signAdminUserCursor, verifyAdminUserCursor } from "@/lib/admin-users-cursor";

export const runtime = "nodejs";

function safeDate(value: unknown) {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function cursorFilter(cursor: { id: string; sortValue: string }, sort: AdminUserSort) {
  const id = new Types.ObjectId(cursor.id);
  const direction = sort === "oldest" || sort === "name" ? "$gt" : "$lt";
  if (sort === "name") {
    return {
      $or: [
        { username: { [direction]: cursor.sortValue } },
        { username: cursor.sortValue, _id: { [direction]: id } },
      ],
    };
  }
  const createdAt = new Date(cursor.sortValue);
  if (Number.isNaN(createdAt.getTime())) return null;
  return {
    $or: [
      { createdAt: { [direction]: createdAt } },
      { createdAt, _id: { [direction]: id } },
    ],
  };
}

export async function GET(request: Request) {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json({ error: "Admin access required." }, { status: error.status });
    }
    console.error("[admin-users] Could not verify admin session:", error);
    return Response.json({ error: "Could not verify admin session." }, { status: 503 });
  }

  const params = new URL(request.url).searchParams;
  const query = params.get("query")?.trim() ?? "";
  const filterValue = params.get("filter") ?? "all";
  const sortValue = params.get("sort") ?? "newest";
  const cursorToken = params.get("cursor") ?? "";
  const limitValue = params.get("limit") ?? "20";
  if (query.length > 120) return Response.json({ error: "Search query must be 120 characters or fewer." }, { status: 400 });
  if (!isAdminUserFilter(filterValue)) return Response.json({ error: "Invalid student filter." }, { status: 400 });
  if (!isAdminUserSort(sortValue)) return Response.json({ error: "Invalid sort order." }, { status: 400 });
  if (!/^\d+$/.test(limitValue) || Number(limitValue) < 1 || Number(limitValue) > 20) {
    return Response.json({ error: "Limit must be between 1 and 20." }, { status: 400 });
  }
  if (cursorToken.length > 1024) return Response.json({ error: "Invalid pagination cursor." }, { status: 400 });

  const filter: AdminUserFilter = filterValue;
  const sort: AdminUserSort = sortValue;
  const limit = Number(limitValue);

  try {
    const parsedCursor = cursorToken ? verifyAdminUserCursor(cursorToken, sort) : null;
    if (cursorToken && !parsedCursor) return Response.json({ error: "Invalid pagination cursor." }, { status: 400 });
    const afterCursor = parsedCursor ? cursorFilter(parsedCursor, sort) : null;
    if (parsedCursor && !afterCursor) return Response.json({ error: "Invalid pagination cursor." }, { status: 400 });

    await connectToDatabase();
    const baseFilter = buildAdminUserFilter(query, filter);
    const match = afterCursor ? { $and: [baseFilter, afterCursor] } : baseFilter;
    const [total, rows] = await Promise.all([
      User.countDocuments(baseFilter),
      User.find(match)
        .select("username email matriculationNumber phoneNumber isActive createdAt authProviders")
        .sort(adminUserSortOrder(sort))
        .limit(limit + 1)
        .lean(),
    ]);

    const hasMore = rows.length > limit;
    const pageRows = rows.slice(0, limit);
    const mockCounts = pageRows.length
      ? await MockAttempt.aggregate([
          { $match: { userId: { $in: pageRows.map((row) => row._id) }, submittedAt: { $ne: null } } },
          { $group: { _id: "$userId", count: { $sum: 1 }, average: { $avg: "$percentage" } } },
        ])
      : [];
    const activityByUser = new Map(mockCounts.map((entry) => [String(entry._id), entry]));
    const items = pageRows.map((row) => {
      const activity = activityByUser.get(String(row._id));
      return {
        username: row.username.trim(),
        email: typeof row.email === "string" ? row.email.trim() || null : null,
        matriculationNumber: row.matriculationNumber.trim().toUpperCase(),
        phoneNumber: typeof row.phoneNumber === "string" ? row.phoneNumber.trim() || null : null,
        createdAt: safeDate(row.createdAt),
        isActive: row.isActive !== false,
        isGoogle: Array.isArray(row.authProviders) && row.authProviders.includes("google"),
        activity: activity
          ? { completedMocks: activity.count, averageScore: Math.round(activity.average * 10) / 10 }
          : null,
      };
    });

    const lastRow = hasMore ? pageRows[pageRows.length - 1] : null;
    const nextCursor = lastRow
      ? signAdminUserCursor({
          id: String(lastRow._id),
          sortValue: sort === "name" ? lastRow.username : safeDate(lastRow.createdAt) ?? "",
          sort,
        })
      : null;
    return Response.json(
      { items, nextCursor, total },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[admin-users] MongoDB user lookup failed:", error);
    return Response.json({ error: "Could not load student accounts." }, { status: 503 });
  }
}
