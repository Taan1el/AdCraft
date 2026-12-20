import assert from "node:assert/strict";

import { scoreBand, scoreColor } from "../apps/web/lib/score-color.ts";

// scoreBand owns the 80/60 cut points — the single source both the chart colour
// (scoreColor, here) and ScoreCard's progress-bar class classify through, so
// the two can never drift. High >= 80, mid 60..79, low < 60, inclusive on each
// lower bound.
{
  assert.equal(scoreBand(100), "high");
  assert.equal(scoreBand(80), "high");
  assert.equal(scoreBand(79), "mid");
  assert.equal(scoreBand(60), "mid");
  assert.equal(scoreBand(59), "low");
  assert.equal(scoreBand(0), "low");
  // Non-finite scores fall through to the low band, never throwing.
  assert.equal(scoreBand(NaN), "low");
  assert.equal(scoreBand(-Infinity), "low");
  assert.equal(scoreBand(Infinity), "high");
}

// scoreColor is exactly the band classification mapped to a colour, so its
// boundaries track scoreBand's at every cut point.
{
  assert.equal(scoreColor(80), scoreColor(100));
  assert.equal(scoreColor(60), scoreColor(79));
  assert.equal(scoreColor(0), scoreColor(59));
  assert.notEqual(scoreColor(80), scoreColor(79));
  assert.notEqual(scoreColor(60), scoreColor(59));
}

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
