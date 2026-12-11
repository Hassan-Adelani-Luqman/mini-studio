/**
 * Small fuzzy matcher for the command palette. Higher is better; null means no match.
 * Exact substrings win (earlier and at word starts more so); otherwise every query letter must
 * appear in order, rewarding consecutive letters and word starts and penalising gaps.
 */
const WORD_BREAK = /[\s\-/·:&(]/;

function isWordStart(text: string, index: number): boolean {
  return index === 0 || WORD_BREAK.test(text[index - 1] ?? '');
}

export function fuzzyScore(query: string, text: string): number | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const haystack = text.toLowerCase();

  const index = haystack.indexOf(needle);
  if (index >= 0) {
    return 1000 - index * 2 + (isWordStart(haystack, index) ? 200 : 0) - haystack.length * 0.1;
  }

  let score = 0;
  let cursor = 0;
  let previous = -2;
  for (const char of needle) {
    if (char === ' ') continue;
    const found = haystack.indexOf(char, cursor);
    if (found === -1) return null;
    score += 10;
    if (found === previous + 1) score += 15;
    if (isWordStart(haystack, found)) score += 20;
    score -= Math.min(found - cursor, 10);
    previous = found;
    cursor = found + 1;
  }
  return score - haystack.length * 0.1;
}

/** Items matching `query`, best first; stable for ties. Empty query keeps the original order. */
export function fuzzyFilter<T>(items: readonly T[], query: string, textOf: (item: T) => string): T[] {
  if (!query.trim()) return [...items];
  return items
    .map((item, order) => ({ item, order, score: fuzzyScore(query, textOf(item)) }))
    .filter((entry): entry is { item: T; order: number; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((entry) => entry.item);
}
