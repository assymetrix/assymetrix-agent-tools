const ISO_DATE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;

/**
 * Parses `2026-10-01`, `2026-10-01T12:00`, `2026-10-01T12:00:00Z` or a time
 * with an offset. A date-time with no zone is read as UTC (JavaScript would
 * read it as local time), the same as the API does.
 */
export function parseIsoDate(value: string): number | undefined {
  const text = value.trim();
  if (!ISO_DATE.test(text)) return undefined;
  const hasTime = text.includes("T") || text.includes("t");
  const hasZone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(text.slice(10));
  const ms = Date.parse(hasTime && !hasZone ? `${text}Z` : text);
  return Number.isNaN(ms) ? undefined : ms;
}

export function toIso(ms: number): string {
  return new Date(ms).toISOString();
}

export const DAY_MS = 86_400_000;
