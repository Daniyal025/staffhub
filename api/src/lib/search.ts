const MAX_TERMS = 6;

/**
 * Turns free text into a Postgres prefix tsquery such as `fat:* & ali:*`, or null when the text
 * has no letters or digits. Only letter and digit runs survive, so the result carries no tsquery
 * syntax; always pass it as a parameter to `to_tsquery('simple', $n)`.
 */
export function toPrefixTsQuery(input: string): string | null {
  const terms = input.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (terms.length === 0) return null;
  return terms
    .slice(0, MAX_TERMS)
    .map((term) => `${term}:*`)
    .join(' & ');
}
