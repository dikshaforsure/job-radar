/**
 * Grounding check: every AI claim must carry a quote that really appears in the source text.
 * Claims whose quote can't be found are dropped, never shown.
 */
export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[•·\-–—*_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function quoteIsInSource(quote: string, ...sources: string[]): boolean {
  const q = normalizeForMatch(quote);
  if (q.length < 3) return false;
  return sources.some((s) => normalizeForMatch(s).includes(q));
}

export function keepGrounded<T extends { quote: string }>(items: T[], ...sources: string[]): { kept: T[]; dropped: number } {
  const kept = items.filter((i) => quoteIsInSource(i.quote, ...sources));
  return { kept, dropped: items.length - kept.length };
}
