export function getAdminDisplayName(): string {
  const override = process.env.ADMIN_DISPLAY_NAME?.trim();
  if (override) return override;

  const username = process.env.ADMIN_USERNAME?.trim() ?? "";
  const separator = username.indexOf("@");
  const name = (separator < 0 ? username : username.slice(0, separator)).trim();
  return name ? `${name[0].toUpperCase()}${name.slice(1)}` : "Admin";
}
