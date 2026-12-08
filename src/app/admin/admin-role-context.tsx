"use client";

import { createContext, useContext, type ReactNode } from "react";

export type AdminProfile = {
  role: "content_admin" | "super_admin";
};

type AdminContextValue = { profile: AdminProfile; displayName: string };
const AdminProfileContext = createContext<AdminContextValue | null>(null);

export function AdminRoleProvider({ profile, displayName, children }: { profile: AdminProfile; displayName: string; children: ReactNode }) {
  return <AdminProfileContext.Provider value={{ profile, displayName }}>{children}</AdminProfileContext.Provider>;
}

export function useAdminProfile() {
  const context = useContext(AdminProfileContext);
  if (!context) throw new Error("Admin profile is not available.");
  return context;
}
