export type FlagBadgeStatus = "pending" | "approved" | "dismissed" | "edited" | "deleted";

export function getFlagBadgeStatus(status: unknown, origin?: unknown): FlagBadgeStatus {
  const value = typeof status === "string" ? status.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  switch (value) {
    case "approved":
    case "approve":
      return "approved";
    case "dismissed":
    case "dismiss":
    case "rejected":
    case "reject":
      return "dismissed";
    case "edited":
    case "updated":
      return "edited";
    case "resolved":
      return origin === "AI_ANALYZED" ? "approved" : "edited";
    case "deleted":
    case "delete":
      return "deleted";
    case "pending":
    case "raw_student_flag":
    case "ready_for_approval":
    default:
      return "pending";
  }
}

export function flagBadgeLabel(status: FlagBadgeStatus) {
  return status[0].toUpperCase() + status.slice(1);
}
