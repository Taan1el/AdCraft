// The remote-analyze fallback policy, kept in its own module — free of the "@/"
// value imports that make api.ts unreachable from the Node test runner — so the
// nuanced re-throw/fall-back rule can be unit-tested directly. This mirrors how
// aggregate helpers live apart from the Supabase-bound history module.

import type { AnalysisResponse } from "@adcraft/shared-types";

export class RemoteAnalyzeError extends Error {
  readonly status: number;

  // Field is assigned in the body rather than via a TypeScript parameter
  // property so this module also runs under Node's strip-only TS loader (used by
  // the scripts/test-web-*.mts runner), which rejects parameter properties.
  constructor(status: number, message: string) {
    super(message);
    this.name = "RemoteAnalyzeError";
    this.status = status;
  }
}

export function remoteAnalyzeErrorMessage(status: number): string {
  return `Analyze request failed with HTTP ${status}`;
}

// Decide whether a failed remote analyze should quietly fall back to the local
// heuristic path (true) or surface to the user (false).
//
// A remote failure reaches the user only when it is a *client* error the local
// heuristics can't legitimately stand in for: a 4xx other than 408 (request
// timeout) and 429 (rate limit). Running an invalid or oversized upload through
// local heuristics would otherwise hide a real client-side rejection behind a
// misleading "successful" analysis.
//
// Availability failures (5xx), those two timeout/throttle codes, and non-HTTP
// errors (a network drop or an AbortController timeout, which arrive as a plain
// Error rather than a RemoteAnalyzeError) all fall back to local heuristics, so
// a flaky or cold-starting backend never blocks an analysis.
export function shouldFallBackToLocal(err: unknown): boolean {
  if (
    err instanceof RemoteAnalyzeError &&
    err.status >= 400 &&
    err.status < 500 &&
    err.status !== 408 &&
    err.status !== 429
  ) {
    return false;
  }
  return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasNumbersInRange(
  value: Record<string, unknown>,
  fields: readonly string[],
  min: number,
  max: number,
): boolean {
  return fields.every((field) => {
    const candidate = value[field];
    return typeof candidate === "number" && Number.isFinite(candidate) && candidate >= min && candidate <= max;
  });
}

function hasNonEmptyStrings(value: Record<string, unknown>, fields: readonly string[]): boolean {
  return fields.every((field) => {
    const candidate = value[field];
    return typeof candidate === "string" && candidate.trim().length > 0;
  });
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isIssue(value: unknown): boolean {
  return isRecord(value) && hasNonEmptyStrings(value, ["id", "category", "severity", "title", "description"]);
}

function isRecommendation(value: unknown): boolean {
  return isRecord(value) && hasNonEmptyStrings(value, ["id", "category", "priority", "title", "action"]);
}

export function isAnnotation(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.type === "box" &&
    hasNonEmptyStrings(value, ["id", "label"]) &&
    hasNumbersInRange(value, ["x", "y", "w", "h"], 0, 1) &&
    // A box must enclose a real region. hasNumbersInRange admits 0, but a
    // zero-width or zero-height box is degenerate — it renders as an invisible
    // overlay that marks nothing. The API's own validator rejects w/h <= 0, so
    // require positive extents here too rather than accept a box no foreign or
    // drifted backend should ever emit.
    (value.w as number) > 0 &&
    (value.h as number) > 0 &&
    (value.x as number) + (value.w as number) <= 1 &&
    (value.y as number) + (value.h as number) <= 1
  );
}

// Required-field shape check for a remote /analyze body. A backend can answer 200 with
// a body that is not an AnalysisResponse at all — an HTML error page from a
// proxy, an empty body, or a `{ "error": ... }` envelope — and `res.ok` alone
// would hand that straight to the UI as a "successful" analysis, rendering
// garbage or crashing a component that reads `categoryScores`/`metrics`.
//
// Validate every required scalar the UI reads while leaving list-item details
// open to compatible backend variants. A false result routes the caller to the
// same local-heuristic fallback a network error already takes.
export function isAnalysisResponseShape(value: unknown): value is AnalysisResponse {
  if (!isRecord(value)) return false;
  if (!hasNumbersInRange(value, ["overallScore"], 0, 100)) {
    return false;
  }
  if (
    !isRecord(value.image) ||
    !isPositiveInteger(value.image.width) ||
    !isPositiveInteger(value.image.height)
  ) {
    return false;
  }
  // These are the six scored-category keys, whose canonical owner is
  // CATEGORY_LABELS in lib/categories.ts. This module must stay free of sibling
  // value imports to load under the strip-only test runner, so the list is a
  // local mirror; the fallback suite pins it to CATEGORY_LABELS so a category
  // added there but missed here (which would wave a short body through as valid)
  // fails the tests instead.
  if (
    !isRecord(value.categoryScores) ||
    !hasNumbersInRange(value.categoryScores, [
      "visualHierarchy",
      "ctaProminence",
      "copyClarity",
      "readability",
      "layoutBalance",
      "trustSignals",
    ], 0, 100)
  ) {
    return false;
  }
  if (
    !isRecord(value.metrics) ||
    !hasNumbersInRange(value.metrics, [
      "whitespaceRatio",
      "visualDensity",
      "contrastScore",
      "ctaSaliencyScore",
    ], 0, 1)
  ) {
    return false;
  }
  return (
    typeof value.analysisId === "string" && value.analysisId.trim().length > 0 &&
    typeof value.summary === "string" && value.summary.trim().length > 0 &&
    Array.isArray(value.issues) && value.issues.every(isIssue) &&
    Array.isArray(value.recommendations) && value.recommendations.every(isRecommendation) &&
    Array.isArray(value.annotations) && value.annotations.every(isAnnotation)
  );
}
