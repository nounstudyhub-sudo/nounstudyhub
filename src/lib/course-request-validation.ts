export function normalizeCourseRequestCode(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, "").trim().toUpperCase() : "";
}

export function normalizeCourseRequestTitle(value: unknown) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()
    : "";
}

export function isValidCourseRequest(value: string) {
  return /^(?=.*[A-Z0-9])[A-Z0-9_]{3,12}$/.test(value);
}

export function isValidCourseRequestTitle(value: string) {
  return value.length >= 3 && value.length <= 120;
}

export function canonicalCourseRequestCode(value: string | null | undefined) {
  return (value ?? "").trim().toUpperCase().replace(/_\d+$/, "");
}

export function courseRequestCodePattern(value: string) {
  const canonicalCode = canonicalCourseRequestCode(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${canonicalCode}(?:_\\d+)?$`, "i");
}

function normalizedTitle(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function courseRequestTitleMatches(first: string, second: string) {
  const normalizedFirst = normalizedTitle(first);
  const normalizedSecond = normalizedTitle(second);
  if (!normalizedFirst || !normalizedSecond) return false;
  if (normalizedFirst === normalizedSecond) return true;
  const shorter = normalizedFirst.length < normalizedSecond.length ? normalizedFirst : normalizedSecond;
  const longer = normalizedFirst.length < normalizedSecond.length ? normalizedSecond : normalizedFirst;
  return shorter.length >= 8 && ` ${longer} `.includes(` ${shorter} `);
}
