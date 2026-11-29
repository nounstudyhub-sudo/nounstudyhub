import { AdminAuthorizationError, requireAdmin } from "@/lib/auth/requireAdmin";
import { PATCH as updateFlag } from "../../flagged-questions/[id]/route";

export async function PATCH(request: Request) {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json(
        { error: error.status === 401 ? "Authentication required." : "Admin access required." },
        { status: error.status },
      );
    }
    throw error;
  }

  const payload = await request.clone().json().catch(() => null) as { id?: unknown } | null;
  if (!payload || typeof payload.id !== "string") {
    return Response.json({ error: "A flagged question ID is required." }, { status: 400 });
  }
  return updateFlag(request, { params: Promise.resolve({ id: payload.id }) });
}
