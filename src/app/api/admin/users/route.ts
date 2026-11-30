import { connectToDatabase } from "@/db";
import { idString, User } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { AdminAuthorizationError } from "@/lib/auth/requireAdmin";

function safeDate(value: unknown) {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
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

  const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 254).toLowerCase() ?? "";
  try {
    await connectToDatabase();
    const rows = await User.find({})
      .select("username email matriculationNumber phoneNumber role isActive createdAt")
      .sort({ createdAt: -1 })
      .lean();
    const users = rows.flatMap((row) => {
      const id = idString(row._id);
      const username = typeof row.username === "string" ? row.username.trim() : "";
      if (!id || !username) return [];
      const role = typeof row.role === "string" ? row.role.trim().toLowerCase() : "";
      if (["admin", "super_admin", "content_admin"].includes(role)) return [];
      const user = {
        id,
        username,
        email: typeof row.email === "string" ? row.email.trim().toLowerCase() || null : null,
        matriculationNumber: typeof row.matriculationNumber === "string"
          ? row.matriculationNumber.trim().toUpperCase()
          : "",
        phoneNumber: typeof row.phoneNumber === "string" ? row.phoneNumber.trim() || null : null,
        role: role || "student",
        isActive: row.isActive !== false,
        createdAt: safeDate(row.createdAt),
      };
      if (query && ![
        user.username,
        user.email ?? "",
        user.matriculationNumber,
        user.phoneNumber ?? "",
      ].some((value) => value.toLowerCase().includes(query))) return [];
      return [user];
    });
    return Response.json({ users });
  } catch (error) {
    console.error("[admin-users] MongoDB user lookup failed:", error);
    return Response.json({ error: "Could not load student accounts." }, { status: 503 });
  }
}
