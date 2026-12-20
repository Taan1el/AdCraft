// The three score bands for a 0-100 overall/category score, and the colour the
// home analyze page and history page paint each band. Those two screens once
// rendered byte-identical copies of this three-band function; hoisting it here
// keeps the bands in one place (and under test, via
// scripts/test-web-score-color.mts) so they can never drift apart.
//
// The 80/60 cut points are owned by `scoreBand` alone. ScoreCard renders the
// same three tiers as Tailwind emerald/amber/rose classes and used to repeat
// the `>= 80`/`>= 60` comparisons inline; it now classifies through `scoreBand`
// too, so a retune of the bands happens in exactly one place rather than
// drifting between the chart colour here and the progress-bar colour there.
export type ScoreBand = "high" | "mid" | "low";

// A non-finite score (missing/malformed metric) fails both comparisons and
// falls through to the low band, matching the previous inline behaviour.
export function scoreBand(v: number): ScoreBand {
  if (v >= 80) return "high";
  if (v >= 60) return "mid";
  return "low";
}

const BAND_COLORS: Record<ScoreBand, string> = {
  high: "#3b82f6",
  mid: "#f59e0b",
  low: "#f87171",
};

export function scoreColor(v: number): string {
  return BAND_COLORS[scoreBand(v)];
}
