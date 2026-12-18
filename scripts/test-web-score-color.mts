import assert from "node:assert/strict";

import { scoreColor } from "../apps/web/lib/score-color.ts";

// Three bands at 80 and 60, inclusive on the lower bound of each. This pins the
// exact cut points the home and history screens share, so the hoisted helper
// stays byte-for-byte compatible with the inline copies it replaced.
{
  // High band (>= 80): blue.
  assert.equal(scoreColor(100), "#3b82f6");
  assert.equal(scoreColor(80), "#3b82f6");
  // Mid band (60..79): amber.
  assert.equal(scoreColor(79), "#f59e0b");
  assert.equal(scoreColor(60), "#f59e0b");
  // Low band (< 60): red.
  assert.equal(scoreColor(59), "#f87171");
  assert.equal(scoreColor(0), "#f87171");
}

// A non-finite score (missing/malformed metric) fails both comparisons and
// falls through to the low band rather than throwing or returning undefined —
// the same behaviour the inline copies had.
{
  assert.equal(scoreColor(NaN), "#f87171");
  assert.equal(scoreColor(-Infinity), "#f87171");
  assert.equal(scoreColor(Infinity), "#3b82f6");
}

console.log("web score-color: ok");
