// Stable severity/priority ordering for the issues and recommendations lists.
//
// The remote /analyze body and the local heuristics both return `issues` and
// `recommendations` in an unspecified order, and IssuesList/RecommendationsList
// rendered them in exactly that order. A low-severity nit could therefore sit
// above a high-severity problem purely by its array position, burying the thing
// the user most needs to see. Rank the known levels high -> medium -> low and
// keep any other (LLM-emitted) value after them, then sort each list so the
// most important items surface first.
//
// Kept free of the "@/" value imports and React so the pure ordering can be
// unit-tested directly under Node's strip-only TS loader, the same way
// lib/aggregates.ts and lib/score-color.ts are.
import type { Issue, Recommendation } from "@adcraft/shared-types";

// Severity and priority share the same low|medium|high scale (plus the open
// `string` the shared type allows). Lower rank sorts earlier, so high is 0.
const LEVEL_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

// An unrecognised or missing level sorts after every known one rather than
// jumping to the top — an unknown value is not evidence of high severity.
const UNKNOWN_RANK = 3;

export function severityRank(level: unknown): number {
  const key = typeof level === "string" ? level.toLowerCase() : "";
  return LEVEL_RANK[key] ?? UNKNOWN_RANK;
}

// Both sorts return a new array and never mutate the caller's list. Array.sort
// is a stable sort (ECMAScript 2019+, guaranteed by the Node runtime these apps
// ship on), so same-rank items keep the backend's original relative order — a
// deliberate tiebreak, not an accident, pinned by the test suite.
export function sortIssuesBySeverity(issues: Issue[]): Issue[] {
  return [...issues].sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
}

export function sortRecommendationsByPriority(recommendations: Recommendation[]): Recommendation[] {
  return [...recommendations].sort((a, b) => severityRank(a.priority) - severityRank(b.priority));
}
