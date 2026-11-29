"use client";

import { createContext, useContext, type ReactNode } from "react";

export type AdminProfile = {
  username: string | null;
  email: string | null;
  role: "content_admin" | "super_admin";
};

const AdminProfileContext = createContext<AdminProfile | null>(null);

export function AdminRoleProvider({ profile, children }: { profile: AdminProfile; children: ReactNode }) {
  return <AdminProfileContext.Provider value={profile}>{children}</AdminProfileContext.Provider>;
}

export function useAdminProfile() {
  const profile = useContext(AdminProfileContext);
  if (!profile) throw new Error("Admin profile is not available.");
  return profile;
}
