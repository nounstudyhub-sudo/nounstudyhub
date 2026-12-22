import type { QueryFilter } from "mongoose";
import type { UserRecord } from "@/db/models";

export type AdminUserFilter = "all" | "active" | "suspended" | "no-email" | "new" | "google";
export type AdminUserSort = "newest" | "oldest" | "name";

const excludedRoles = ["admin", "super_admin", "content_admin"];

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildAdminUserSearchFilter(query: string): QueryFilter<UserRecord> {
  const search = query.trim();
  if (!search) return {};

  const compactMatric = search.replace(/\s+/g, "");
  const matricPattern = [...compactMatric].map(escapeRegex).join("\\s*");
  return {
    $or: [
      { username: { $regex: escapeRegex(search), $options: "i" } },
      { email: { $regex: escapeRegex(search), $options: "i" } },
      { matriculationNumber: { $regex: matricPattern, $options: "i" } },
    ],
  };
}

export function buildAdminUserFilter(query: string, filter: AdminUserFilter, now = new Date()): QueryFilter<UserRecord> {
  const clauses: QueryFilter<UserRecord>[] = [
    { role: { $nin: excludedRoles } },
  ];
  const searchFilter = buildAdminUserSearchFilter(query);
  if (Object.keys(searchFilter).length) clauses.push(searchFilter);

  if (filter === "active") clauses.push({ isActive: { $ne: false } });
  if (filter === "suspended") clauses.push({ isActive: false });
  if (filter === "no-email") clauses.push({ $or: [{ email: { $exists: false } }, { email: null }, { email: "" }] });
  if (filter === "new") clauses.push({ createdAt: { $gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) } });
  if (filter === "google") clauses.push({ authProviders: "google" });

  return { $and: clauses };
}

export function isAdminUserFilter(value: string): value is AdminUserFilter {
  return ["all", "active", "suspended", "no-email", "new", "google"].includes(value);
}

export function isAdminUserSort(value: string): value is AdminUserSort {
  return ["newest", "oldest", "name"].includes(value);
}

export function adminUserSortOrder(sort: AdminUserSort): Record<string, 1 | -1> {
  if (sort === "oldest") return { createdAt: 1 as const, _id: 1 as const };
  if (sort === "name") return { username: 1 as const, _id: 1 as const };
  return { createdAt: -1 as const, _id: -1 as const };
}

export function adminUserCursorValue(row: Pick<UserRecord, "_id" | "createdAt" | "username">, sort: AdminUserSort) {
  return {
    id: String(row._id),
    sortValue: sort === "name" ? row.username : row.createdAt.toISOString(),
    sort,
  };
}
