import assert from "node:assert/strict";

import {
  severityRank,
  sortIssuesBySeverity,
  sortRecommendationsByPriority,
} from "../apps/web/lib/issue-order.ts";

import type { Issue, Recommendation } from "../packages/shared-types/src/index.ts";

// severityRank orders the known levels high -> medium -> low (lower sorts
// earlier), and drops any unrecognised or missing value to the end rather than
// letting an unknown string masquerade as high severity.
{
  assert.equal(severityRank("high"), 0);
  assert.equal(severityRank("medium"), 1);
  assert.equal(severityRank("low"), 2);
  assert.ok(severityRank("high") < severityRank("medium"));
  assert.ok(severityRank("medium") < severityRank("low"));
  // Unknown / malformed values rank after every known level.
  assert.ok(severityRank("catastrophic") > severityRank("low"));
  assert.ok(severityRank("") > severityRank("low"));
  assert.ok(severityRank(undefined) > severityRank("low"));
  assert.ok(severityRank(null) > severityRank("low"));
  // The shared type is `"low" | "medium" | "high" | string`, so a backend may
  // emit any casing; match case-insensitively instead of dropping "High" to the
  // bottom next to genuine junk.
  assert.equal(severityRank("HIGH"), severityRank("high"));
  assert.equal(severityRank("Medium"), severityRank("medium"));
}

const issue = (id: string, severity: string): Issue => ({
  id,
  category: "visualHierarchy",
  severity,
  title: `issue ${id}`,
  description: "d",
});

// sortIssuesBySeverity surfaces high-severity issues first and sinks the rest.
{
  const input = [issue("a", "low"), issue("b", "high"), issue("c", "medium")];
  const ordered = sortIssuesBySeverity(input);
  assert.deepEqual(ordered.map((i) => i.id), ["b", "c", "a"]);
  // The caller's array is never mutated — a new array is returned.
  assert.deepEqual(input.map((i) => i.id), ["a", "b", "c"]);
}

// Same-rank items keep the backend's original relative order (stable sort), so
// the ordering is deterministic rather than reshuffling equal-severity items.
{
  const input = [
    issue("h1", "high"),
    issue("m1", "medium"),
    issue("h2", "high"),
    issue("m2", "medium"),
  ];
  const ordered = sortIssuesBySeverity(input);
  assert.deepEqual(ordered.map((i) => i.id), ["h1", "h2", "m1", "m2"]);
}

// Unknown severities land after all known ones, still in their original order.
{
  const input = [issue("u", "weird"), issue("l", "low"), issue("h", "high")];
  const ordered = sortIssuesBySeverity(input);
  assert.deepEqual(ordered.map((i) => i.id), ["h", "l", "u"]);
}

// An empty list is returned as a fresh empty array (not the same reference,
// never undefined), so the component can map over it unconditionally.
{
  const input: Issue[] = [];
  const ordered = sortIssuesBySeverity(input);
  assert.deepEqual(ordered, []);
  assert.notEqual(ordered, input);
}

const rec = (id: string, priority: string): Recommendation => ({
  id,
  category: "ctaProminence",
  priority,
  title: `rec ${id}`,
  action: "do the thing",
});

// Recommendations use the same scale under the `priority` field; the highest
// priority fix surfaces first, same stability guarantee.
{
  const input = [rec("a", "low"), rec("b", "high"), rec("c", "high"), rec("d", "medium")];
  const ordered = sortRecommendationsByPriority(input);
  assert.deepEqual(ordered.map((r) => r.id), ["b", "c", "d", "a"]);
  assert.deepEqual(input.map((r) => r.id), ["a", "b", "c", "d"]);
}

console.log("web issue-order: ok");
