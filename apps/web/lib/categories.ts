import type { CategoryScores } from "@/lib/types";

// Human-readable labels for the six scored categories, keyed by the camelCase
// identifiers used across the API, the schema, and the local heuristics.
export const CATEGORY_LABELS: Record<keyof CategoryScores, string> = {
  visualHierarchy: "Visual hierarchy",
  ctaProminence: "CTA prominence",
  copyClarity: "Copy clarity",
  readability: "Readability",
  layoutBalance: "Layout balance",
  trustSignals: "Trust signals",
};

// The canonical ordered list of the six scored-category keys, derived from
// CATEGORY_LABELS so the two can never drift: adding or removing a category is a
// one-line edit to the label map above and every consumer follows. Callers that
// iterate the categories (dashboard aggregates, the remote /analyze shape guard)
// used to keep their own hardcoded copy of these six identifiers, so a schema
// change meant editing several lists in lockstep or silently dropping a category
// from one screen. They now import this single owner instead. Object.keys
// preserves the label map's insertion order, so the iteration order is stable
// and matches the order the categories are declared above.
export const CATEGORY_KEYS = Object.keys(CATEGORY_LABELS) as (keyof CategoryScores)[];

// Issue/recommendation `category` values are free strings (an LLM can emit
// anything), so an unknown category is returned verbatim rather than rendering
// a raw camelCase identifier like "ctaProminence" to the user.
export function categoryLabel(category: string): string {
  return (CATEGORY_LABELS as Record<string, string>)[category] ?? category;
}
