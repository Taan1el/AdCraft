// Score band colour for a 0-100 overall/category score. The home analyze page
// and the history page rendered byte-identical copies of this three-band
// function; hoisting it here keeps the bands in one place (and under test, via
// scripts/test-web-score-color.mts) so the two screens can never drift apart.
//
// Bands mirror ScoreCard's emerald/amber/rose tiers at the same 80/60 cut
// points. A non-finite score (missing/malformed metric) fails both comparisons
// and falls through to the low band, matching the previous inline behaviour.
export function scoreColor(v: number): string {
  if (v >= 80) return "#3b82f6";
  if (v >= 60) return "#f59e0b";
  return "#f87171";
}
