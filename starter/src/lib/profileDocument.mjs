export function normalizeOptionalUrl(value) {
  const trimmedValue = typeof value === "string" ? value.trim() : "";
  return trimmedValue || null;
}
