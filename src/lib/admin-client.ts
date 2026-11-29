export function redirectOnAdminUnauthorized(response: Response) {
  if (
    (response.status === 401 || response.status === 403)
    && typeof window !== "undefined"
    && window.location.pathname !== "/admin/login"
  ) {
    window.location.replace("/admin/login");
  }
}
