import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { AdminAuthorizationError, requireAdmin } from "@/lib/auth/requireAdmin";
import { buildAdminUserSearchFilter } from "@/lib/admin-users";

export async function GET(request: Request) {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json({ error: "Admin access required." }, { status: error.status });
    }
    console.error("[admin-users-counts] Could not verify admin session:", error);
    return Response.json({ error: "Could not verify admin session." }, { status: 503 });
  }

  const query = new URL(request.url).searchParams.get("query")?.trim() ?? "";
  if (query.length > 120) return Response.json({ error: "Search query must be 120 characters or fewer." }, { status: 400 });

  try {
    await connectToDatabase();
    const weekStart = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const studentMatch = { role: { $nin: ["admin", "super_admin", "content_admin"] } };
    const searchFilter = buildAdminUserSearchFilter(query);
    const group = {
      _id: null,
      total: { $sum: 1 },
      active: { $sum: { $cond: [{ $ne: ["$isActive", false] }, 1, 0] } },
      suspended: { $sum: { $cond: [{ $eq: ["$isActive", false] }, 1, 0] } },
      newThisWeek: { $sum: { $cond: [{ $gte: ["$createdAt", weekStart] }, 1, 0] } },
      emailLinked: {
        $sum: {
          $cond: [
            { $and: [{ $ne: ["$email", null] }, { $ne: ["$email", ""] }] },
            1,
            0,
          ],
        },
      },
      noEmail: {
        $sum: {
          $cond: [
            { $or: [{ $eq: [{ $ifNull: ["$email", null] }, null] }, { $eq: ["$email", ""] }] },
            1,
            0,
          ],
        },
      },
      google: {
        $sum: {
          $cond: [{ $in: ["google", { $ifNull: ["$authProviders", []] }] }, 1, 0],
        },
      },
    };

    const [result] = await User.aggregate([
      { $match: studentMatch },
      {
        $facet: {
          overall: [{ $group: { ...group } }],
          matching: [
            ...(Object.keys(searchFilter).length ? [{ $match: searchFilter }] : []),
            { $group: { ...group } },
          ],
        },
      },
    ]);
    const overall = result?.overall?.[0] ?? {};
    const matching = result?.matching?.[0] ?? {};
    return Response.json(
      {
        total: overall.total ?? 0,
        newThisWeek: overall.newThisWeek ?? 0,
        emailLinked: overall.emailLinked ?? 0,
        active: overall.active ?? 0,
        filters: {
          all: matching.total ?? 0,
          active: matching.active ?? 0,
          suspended: matching.suspended ?? 0,
          noEmail: matching.noEmail ?? 0,
          new: matching.newThisWeek ?? 0,
          google: matching.google ?? 0,
          suspendedAvailable: (overall.suspended ?? 0) > 0,
          googleAvailable: (overall.google ?? 0) > 0,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[admin-users-counts] Could not aggregate user counts:", error);
    return Response.json({ error: "Could not load student counts." }, { status: 503 });
  }
}
