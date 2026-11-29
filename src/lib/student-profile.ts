export function normalizeMatriculationNumber(value: string) {
  const compact = value.toUpperCase().replace(/[\s/-]/g, "");
  if (!/^(?:NOUN?)?\d{9}$/.test(compact)) return null;
  return `NOU${compact.replace(/^NOUN?/, "")}`;
}

export function normalizeNigerianPhoneDigits(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("234")) digits = digits.slice(3);
  if (digits.startsWith("0") && digits.length > 1) digits = digits.slice(1);
  return digits.slice(0, 10);
}
