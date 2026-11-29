import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import "../admin.css";
import { getAdminProfile } from "@/lib/auth/requireAdmin";
import { AdminRoleProvider } from "../admin-role-context";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({ children }: { children: ReactNode }) {
  const profile = await getAdminProfile();
  if (!profile) redirect("/admin/login");

  return <AdminRoleProvider profile={profile}>{children}</AdminRoleProvider>;
}
