import { connectToDatabase } from "@/db";
import { AdminAudit, User } from "@/db/models";
import { getAdminDisplayName } from "@/lib/admin-display-name";
import { AdminAuthorizationError, requireAdmin } from "@/lib/auth/requireAdmin";
import {
  adminUserSortOrder,
  buildAdminUserFilter,
  isAdminUserFilter,
  isAdminUserSort,
} from "@/lib/admin-users";

export const runtime = "nodejs";

function csvCell(value: string) {
  const formulaSafe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

function formatCsvDate(value: unknown) {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

export async function GET(request: Request) {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json({ error: "Admin access required." }, { status: error.status });
    }
    console.error("[admin-users-export] Could not verify admin session:", error);
    return Response.json({ error: "Could not verify admin session." }, { status: 503 });
  }

  const params = new URL(request.url).searchParams;
  const query = params.get("query")?.trim() ?? "";
  const filterValue = params.get("filter") ?? "all";
  const sortValue = params.get("sort") ?? "newest";
  if (query.length > 120) return Response.json({ error: "Search query must be 120 characters or fewer." }, { status: 400 });
  if (!isAdminUserFilter(filterValue)) return Response.json({ error: "Invalid student filter." }, { status: 400 });
  if (!isAdminUserSort(sortValue)) return Response.json({ error: "Invalid sort order." }, { status: 400 });

  try {
    await connectToDatabase();
    const filter = buildAdminUserFilter(query, filterValue);
    const cursor = User.find(filter)
      .select("username email matriculationNumber phoneNumber isActive createdAt")
      .sort(adminUserSortOrder(sortValue))
      .lean()
      .cursor();
    await AdminAudit.create({
      action: "users_export",
      actor: getAdminDisplayName(),
      detail: { filter: filterValue, sort: sortValue, hasQuery: Boolean(query) },
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("Username,Email,Matric number,Phone,Joined,Status\r\n"));
      },
      async pull(controller) {
        try {
          const user = await cursor.next();
          if (!user) {
            controller.close();
            await cursor.close();
            return;
          }
          const values = [
            user.username,
            typeof user.email === "string" ? user.email : "",
            user.matriculationNumber,
            typeof user.phoneNumber === "string" ? user.phoneNumber : "",
            formatCsvDate(user.createdAt),
            user.isActive === false ? "Suspended" : "Active",
          ];
          controller.enqueue(encoder.encode(`${values.map((value) => csvCell(String(value ?? ""))).join(",")}\r\n`));
        } catch (error) {
          console.error("[admin-users-export] CSV stream failed:", error);
          await cursor.close();
          controller.error(error);
        }
      },
      async cancel() {
        await cursor.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": 'attachment; filename="users.csv"',
        "Content-Type": "text/csv; charset=utf-8",
      },
    });
  } catch (error) {
    console.error("[admin-users-export] Could not start CSV export:", error);
    return Response.json({ error: "Could not export student accounts." }, { status: 503 });
  }
}
