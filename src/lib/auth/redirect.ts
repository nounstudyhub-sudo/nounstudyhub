const REDIRECT_ORIGIN = "https://student-redirect.invalid";

export function getSafeStudentRedirect(value: unknown): string | null {
  if (
    typeof value !== "string"
    || !value.startsWith("/")
    || value.startsWith("//")
    || value.includes("://")
  ) return null;

  try {
    const destination = new URL(value, REDIRECT_ORIGIN);
    if (destination.origin !== REDIRECT_ORIGIN) return null;
    const normalizedPath = destination.pathname.replace(/\/+$/, "") || "/";
    if (normalizedPath === "/" || normalizedPath === "/login" || normalizedPath === "/signup") return null;
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return null;
  }
}

export function getStudentRedirect(value: unknown): string {
  return getSafeStudentRedirect(value) ?? "/dashboard";
}
