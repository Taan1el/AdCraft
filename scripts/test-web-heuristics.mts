import assert from "node:assert/strict";

import {
  aspectScore,
  buildAnnotations,
  buildIssues,
  buildRecommendations,
  buildSummary,
  contrastRatio,
  EXPOSURE_ADVICE_BAND,
  EXPOSURE_ISSUE_BAND,
  luminance,
  OVERALL_WEIGHTS,
  overallFromScores,
  scoreFromTarget,
  sobelEdgeRatio,
} from "../apps/web/lib/heuristics.ts";
import type { CategoryScores } from "@adcraft/shared-types";
import { isAnnotation } from "../apps/web/lib/analyze-fallback.ts";

for (const [width, height] of [[1, 1], [1, 8], [8, 1], [2, 2], [2, 8], [8, 2]]) {
  const result = sobelEdgeRatio({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });

  assert.deepEqual(
    result,
    { ratio: 0, topRatio: 0, bottomRatio: 0 },
    `${width}x${height} image must produce finite zero edge ratios`,
  );
}

const regular = sobelEdgeRatio({
  width: 3,
  height: 3,
  data: new Uint8ClampedArray(3 * 3 * 4),
});
assert.ok(Object.values(regular).every(Number.isFinite), "regular edge ratios must stay finite");

const oddHeightData = new Uint8ClampedArray(3 * 5 * 4);
for (let y = 0; y < 5; y++) {
  const value = [0, 0, 255, 255, 0][y];
  for (let x = 0; x < 3; x++) {
    const offset = (y * 3 + x) * 4;
    oddHeightData.set([value, value, value, 255], offset);
  }
}
const oddHeight = sobelEdgeRatio({ width: 3, height: 5, data: oddHeightData });
assert.deepEqual(
  oddHeight,
  { ratio: 1, topRatio: 1, bottomRatio: 1 },
  "odd-height region ratios must use their actual pixel counts",
);

console.log("Heuristic edge-ratio tests passed.");

// ---------------------------------------------------------------------------
// Issue/recommendation taxonomy coverage.
//
// Every issue/recommendation the client emits carries a `category` that the UI
// looks up in CATEGORY_LABELS (lib/categories.ts) and a level field the badge
// styling switches on. A drifted value — a snake_case category, a "warning"
// severity — renders raw or unstyled, the exact bug the API guards against in
// test_deterministic_issue_categories_match_category_taxonomy. The web side had
// no equivalent guard, so pin the taxonomy here and drive every branch through
// it. These six keys mirror `ScoreCategory` / CategoryScores in
// @adcraft/shared-types and the API schema; keep them in lockstep.
const VALID_CATEGORIES = new Set([
  "visualHierarchy",
  "ctaProminence",
  "copyClarity",
  "readability",
  "layoutBalance",
  "trustSignals",
]);
const VALID_LEVELS = new Set(["low", "medium", "high"]);

const baseMetrics = {
  width: 1200,
  height: 628,
  aspectRatio: 1200 / 628,
  // brightnessMean/Std are normalized 0-1 (measureBrightness); 0.5 sits in the
  // healthy exposure band so it triggers neither the dark nor washed-out branch.
  brightnessMean: 0.5,
  brightnessStd: 0.16,
  paletteSize: 6,
};

// Fixtures chosen to collectively exercise every issue and recommendation
// branch: a crowded low-contrast frame with a flat hierarchy, an over-sparse
// high-contrast frame, and a healthy frame that should fall through to the
// A/B-test recommendation.
const fixtures = [
  {
    metrics: {
      ...baseMetrics,
      whitespaceRatio: 0.05,
      visualDensity: 0.5,
      contrastScore: 2,
      ctaSaliencyScore: 0,
      topRegionDensity: 0.5,
      bottomRegionDensity: 0.5,
    },
    scores: {
      visualHierarchy: 40,
      ctaProminence: 45,
      copyClarity: 40,
      readability: 30,
      layoutBalance: 35,
      trustSignals: 50,
    },
  },
  {
    metrics: {
      ...baseMetrics,
      whitespaceRatio: 0.8,
      visualDensity: 0.05,
      contrastScore: 8,
      ctaSaliencyScore: 1,
      topRegionDensity: 0.4,
      bottomRegionDensity: 0.05,
    },
    scores: {
      visualHierarchy: 80,
      ctaProminence: 70,
      copyClarity: 80,
      readability: 95,
      layoutBalance: 70,
      trustSignals: 75,
    },
  },
  {
    metrics: {
      ...baseMetrics,
      whitespaceRatio: 0.3,
      visualDensity: 0.12,
      contrastScore: 8,
      ctaSaliencyScore: 0.9,
      topRegionDensity: 0.3,
      bottomRegionDensity: 0.1,
    },
    scores: {
      visualHierarchy: 85,
      ctaProminence: 80,
      copyClarity: 82,
      readability: 95,
      layoutBalance: 80,
      trustSignals: 78,
    },
  },
  {
    // Under-exposed frame: exercises the brightness-extreme issue and the
    // fix-exposure recommendation while other metrics stay healthy.
    metrics: {
      ...baseMetrics,
      brightnessMean: 0.05,
      brightnessStd: 0.04,
      whitespaceRatio: 0.3,
      visualDensity: 0.12,
      contrastScore: 8,
      ctaSaliencyScore: 0.9,
      topRegionDensity: 0.3,
      bottomRegionDensity: 0.1,
    },
    scores: {
      visualHierarchy: 85,
      ctaProminence: 80,
      copyClarity: 82,
      readability: 95,
      layoutBalance: 80,
      trustSignals: 40,
    },
  },
];

const seenIssueIds = new Set<string>();
const seenRecIds = new Set<string>();

for (const { metrics, scores } of fixtures) {
  const issues = buildIssues(metrics as never, scores as never);
  const recs = buildRecommendations(metrics as never, scores as never);

  for (const issue of issues) {
    assert.ok(
      VALID_CATEGORIES.has(issue.category),
      `issue ${issue.id} has unknown category ${issue.category}`,
    );
    assert.ok(
      VALID_LEVELS.has(issue.severity),
      `issue ${issue.id} has unknown severity ${issue.severity}`,
    );
    seenIssueIds.add(issue.id);
  }

  for (const rec of recs) {
    assert.ok(
      VALID_CATEGORIES.has(rec.category),
      `rec ${rec.id} has unknown category ${rec.category}`,
    );
    assert.ok(
      VALID_LEVELS.has(rec.priority),
      `rec ${rec.id} has unknown priority ${rec.priority}`,
    );
    seenRecIds.add(rec.id);
  }
}

// The fixtures are meant to reach every branch; if a builder grows a new one it
// should come with a fixture that covers it (and proves its taxonomy is valid).
for (const id of ["contrast-low", "whitespace-low", "whitespace-high", "density-high", "cta-weak", "hierarchy-flat", "brightness-extreme"]) {
  assert.ok(seenIssueIds.has(id), `no fixture triggered issue "${id}"`);
}
for (const id of ["boost-contrast", "stronger-cta", "reduce-clutter", "add-padding", "ab-test", "fix-exposure"]) {
  assert.ok(seenRecIds.has(id), `no fixture triggered recommendation "${id}"`);
}

console.log("Heuristic issue/recommendation taxonomy tests passed.");

// ---------------------------------------------------------------------------
// Exposure-band invariant.
//
// The brightness thresholds used to live as bare literals in both builders and
// had drifted to 0.12/0.9 (issue) vs 0.15/0.88 (advice). They are now shared
// constants, and the contract is that the advice band fully contains the issue
// band on both ends: any frame flagged as an exposure *problem* must also get a
// fix *recommendation* — never a red issue with no advice on how to fix it.
assert.ok(
  EXPOSURE_ADVICE_BAND.dark >= EXPOSURE_ISSUE_BAND.dark,
  "advice dark cutoff must be at least the issue dark cutoff",
);
assert.ok(
  EXPOSURE_ADVICE_BAND.light <= EXPOSURE_ISSUE_BAND.light,
  "advice light cutoff must be at most the issue light cutoff",
);

// Drive it through the real builders across the full brightness range: wherever
// the brightness-extreme issue fires, the fix-exposure recommendation must fire
// too. This catches a future edit that widens the issue band past the advice
// band even if the constants above are edited in lockstep with it.
const exposureProbe = {
  ...baseMetrics,
  whitespaceRatio: 0.3,
  visualDensity: 0.12,
  contrastScore: 8,
  ctaSaliencyScore: 0.9,
  topRegionDensity: 0.3,
  bottomRegionDensity: 0.1,
};
const exposureScores = {
  visualHierarchy: 85,
  ctaProminence: 80,
  copyClarity: 82,
  readability: 95,
  layoutBalance: 80,
  trustSignals: 78,
};
for (let step = 0; step <= 100; step++) {
  const brightnessMean = step / 100;
  const metrics = { ...exposureProbe, brightnessMean };
  const hasIssue = buildIssues(metrics as never, exposureScores as never)
    .some((issue) => issue.id === "brightness-extreme");
  const hasRec = buildRecommendations(metrics as never, exposureScores as never)
    .some((rec) => rec.id === "fix-exposure");
  if (hasIssue) {
    assert.ok(
      hasRec,
      `brightnessMean ${brightnessMean.toFixed(2)} flags an exposure issue but offers no fix recommendation`,
    );
  }
}

console.log("Heuristic exposure-band invariant tests passed.");

// ---------------------------------------------------------------------------
// Summary-sentence invariants.
//
// buildSummary writes the one-line verdict the results screen leads with. It
// names the weakest category and picks a tier word from the overall score.
// Two ways it can quietly go wrong, neither caught before now: it could name a
// category that is not actually the lowest, or — because it maps the raw
// CategoryScores key to a human label — a missing/renamed key would leak a
// camelCase token like "trustSignals" straight into user-facing copy. Pin both,
// plus the tier thresholds at their boundaries so an off-by-one there can't
// silently reword every result.
const CATEGORY_KEYS = [
  "visualHierarchy",
  "ctaProminence",
  "copyClarity",
  "readability",
  "layoutBalance",
  "trustSignals",
] as const;

// Human labels buildSummary is expected to use — the moment a key leaks
// unmapped, its camelCase form would appear verbatim instead of one of these.
const CATEGORY_LABELS: Record<(typeof CATEGORY_KEYS)[number], string> = {
  visualHierarchy: "visual hierarchy",
  ctaProminence: "CTA prominence",
  copyClarity: "copy clarity",
  readability: "readability",
  layoutBalance: "layout balance",
  trustSignals: "trust signals",
};

// The summary must name whichever category actually holds the minimum score.
// Drive one distinct low per category so a hard-coded or mis-sorted pick fails.
for (const weakKey of CATEGORY_KEYS) {
  const scores = Object.fromEntries(
    CATEGORY_KEYS.map((key) => [key, key === weakKey ? 20 : 80]),
  ) as Record<(typeof CATEGORY_KEYS)[number], number>;
  const summary = buildSummary(scores as never, 70);
  assert.ok(
    summary.includes(CATEGORY_LABELS[weakKey]),
    `summary should name the weakest category "${weakKey}" (${CATEGORY_LABELS[weakKey]})`,
  );
  // No raw camelCase key may reach the copy — only its mapped label. Skip
  // "readability", whose label is legitimately identical to its key; the guard
  // still catches every compound key (trustSignals, visualHierarchy, …) leaking.
  for (const key of CATEGORY_KEYS) {
    if (CATEGORY_LABELS[key] === key) continue;
    assert.ok(
      !summary.includes(key),
      `summary leaked the raw key "${key}" instead of a human label`,
    );
  }
}

// Tier word is chosen by overall: >=80 strong, >=65 decent, >=50 mixed, else
// weak. Check each boundary and the value just below it.
const flatScores = Object.fromEntries(
  CATEGORY_KEYS.map((key) => [key, 50]),
) as Record<(typeof CATEGORY_KEYS)[number], number>;
for (const [overall, tier] of [
  [80, "strong"],
  [79, "decent"],
  [65, "decent"],
  [64, "mixed"],
  [50, "mixed"],
  [49, "weak"],
] as const) {
  const summary = buildSummary(flatScores as never, overall);
  assert.ok(
    summary.includes(`${tier} overall (${overall}/100)`),
    `overall ${overall} should read as "${tier}" but got: ${summary}`,
  );
}

// Ties: when two or more categories share the minimum score, which one gets
// named is not arbitrary — buildSummary takes `.sort(...)[0]`, and Array.sort
// is a stable sort, so the earliest category in the CategoryScores key order
// wins. That order is the one deriveScores emits (and CATEGORY_KEYS mirrors it),
// so the pick is deterministic rather than engine-dependent. Pin it so a
// reordered scores object or a switch to an unstable selection can't silently
// start blaming a different category on every tied result.
{
  // An all-equal record blames the first category in canonical order.
  const allTied = Object.fromEntries(
    CATEGORY_KEYS.map((key) => [key, 50]),
  ) as Record<(typeof CATEGORY_KEYS)[number], number>;
  assert.ok(
    buildSummary(allTied as never, 50).includes(CATEGORY_LABELS[CATEGORY_KEYS[0]]),
    `an all-equal tie should name "${CATEGORY_LABELS[CATEGORY_KEYS[0]]}" (first in order)`,
  );

  // A two-way tie for the minimum names whichever of the two comes first.
  for (let i = 0; i < CATEGORY_KEYS.length; i++) {
    for (let j = i + 1; j < CATEGORY_KEYS.length; j++) {
      const scores = Object.fromEntries(
        CATEGORY_KEYS.map((key, idx) => [key, idx === i || idx === j ? 20 : 80]),
      ) as Record<(typeof CATEGORY_KEYS)[number], number>;
      const summary = buildSummary(scores as never, 60);
      assert.ok(
        summary.includes(CATEGORY_LABELS[CATEGORY_KEYS[i]]),
        `tie between "${CATEGORY_KEYS[i]}" and "${CATEGORY_KEYS[j]}" should name the earlier "${CATEGORY_KEYS[i]}"`,
      );
    }
  }
}

console.log("Heuristic summary-sentence invariant tests passed.");

// ---------------------------------------------------------------------------
// Score-mapping curve: scoreFromTarget + aspectScore.
//
// These pure helpers turn a raw measurement into a 0..100 category score and
// back the per-slot aspect-ratio grade. They feed every deriveScores() output
// but had no direct coverage, so a retuned band or a sign flip in the falloff
// math could regress silently behind the higher-level builder tests.
{
  // Anything inside [idealMin, idealMax] is a perfect 100.
  assert.equal(scoreFromTarget(0.5, 0.4, 0.6, 0.2), 100);
  assert.equal(scoreFromTarget(0.4, 0.4, 0.6, 0.2), 100, "lower bound is inclusive");
  assert.equal(scoreFromTarget(0.6, 0.4, 0.6, 0.2), 100, "upper bound is inclusive");

  // Outside the band the score falls off linearly by distance/falloff, and a
  // full falloff away scores 0 (100 - 100%).
  assert.equal(scoreFromTarget(0.2, 0.4, 0.6, 0.2), 0, "one falloff below floors at 0");
  assert.equal(scoreFromTarget(0.8, 0.4, 0.6, 0.2), 0, "one falloff above floors at 0");
  assert.equal(scoreFromTarget(0.5, 0.4, 0.6, 0.2), 100);
  // Half a falloff away → 50 (float math, so compare within a small epsilon).
  assert.ok(Math.abs(scoreFromTarget(0.3, 0.4, 0.6, 0.2) - 50) < 1e-9);
  assert.ok(Math.abs(scoreFromTarget(0.7, 0.4, 0.6, 0.2) - 50) < 1e-9);
  // Beyond a full falloff clamps at 0 rather than going negative.
  assert.equal(scoreFromTarget(10, 0.4, 0.6, 0.2), 0);

  // aspectScore grades the measured ratio against the ideal band for the slot.
  // A social ad is square-ish (0.8..1.25): 1:1 is perfect, a 1.91:1 banner is not.
  assert.equal(aspectScore("social_ad", 1), 100);
  assert.ok(aspectScore("social_ad", 1.91) < 100, "a wide ratio is off-target for a square slot");
  // A display ad wants ~1.5..1.95: the same 1.91:1 banner is on-target there.
  assert.equal(aspectScore("display_ad", 1.9), 100);
  // Every slot stays inside [0, 100] even for an absurd ratio.
  for (const adType of ["display_ad", "landing_hero", "email_hero", "social_ad"] as const) {
    const score = aspectScore(adType, 42);
    assert.ok(score >= 0 && score <= 100, `${adType} aspect score must stay in [0,100]`);
  }
}

console.log("Heuristic score-mapping curve tests passed.");

// ---------------------------------------------------------------------------
// Color math: luminance + contrastRatio (WCAG).
//
// contrastRatio drives the contrast metric and the low-contrast issue. The two
// functions are pure RGB math with no canvas dependency, so pin the known WCAG
// anchor points: black vs white is exactly 21:1 and is symmetric regardless of
// argument order, and an identical pair is exactly 1:1.
{
  const black = { r: 0, g: 0, b: 0 };
  const white = { r: 255, g: 255, b: 255 };

  assert.equal(luminance(black), 0, "black has zero relative luminance");
  assert.equal(luminance(white), 1, "white has unit relative luminance");

  // (1 + 0.05) / (0 + 0.05) = 21.
  assert.equal(Math.round(contrastRatio(black, white)), 21);
  assert.equal(
    contrastRatio(black, white),
    contrastRatio(white, black),
    "contrast is order-independent",
  );
  assert.equal(contrastRatio(white, white), 1, "identical colors contrast 1:1");
  assert.equal(contrastRatio(black, black), 1, "identical colors contrast 1:1");

  // A mid grey sits strictly between the extremes.
  const grey = { r: 128, g: 128, b: 128 };
  const gl = luminance(grey);
  assert.ok(gl > 0 && gl < 1, "mid grey luminance lies between black and white");
}

// buildAnnotations: the local heuristic path must emit the same kind of
// pixel-anchored overlay boxes the remote/worker paths do, so the annotated
// preview isn't empty offline. Each box is validated against isAnnotation —
// the very predicate the fallback path runs on remote /analyze bodies — rather
// than a hand-copied in-bounds check, so the local producer can never emit a
// box its own response validator would reject (type "box", non-empty id/label,
// positive extents inside the unit square).
{
  // Healthy contrast (>= 4.5:1): only the CTA-region box, no low-contrast flag.
  const good = buildAnnotations({ ...baseMetrics, contrastScore: 7 } as never);
  assert.ok(good.length >= 1, "a CTA-region box is always emitted");
  assert.ok(good.every(isAnnotation), "every box passes the response validator");
  assert.ok(
    good.some((a) => a.id === "cta-region"),
    "the CTA region is always annotated",
  );
  assert.ok(
    !good.some((a) => a.id === "low-contrast"),
    "no low-contrast box when contrast is healthy",
  );

  // Poor contrast (< 4.5:1): the low-contrast headline box appears too.
  const poor = buildAnnotations({ ...baseMetrics, contrastScore: 2.5 } as never);
  assert.ok(poor.every(isAnnotation), "every box passes the response validator");
  assert.ok(
    poor.some((a) => a.id === "low-contrast"),
    "low contrast adds a headline-band box",
  );

  // Unique ids, matching the invariant the API enforces on its annotations.
  const ids = poor.map((a) => a.id);
  assert.equal(ids.length, new Set(ids).size, "annotation ids are unique");
}

console.log("Heuristic color-math tests passed.");

// overallFromScores: the six category weights must sum to exactly 1.0 so the
// weighted mean of 0-100 category scores is itself a 0-100 score. Pinning the
// sum — and that every category carries exactly one weight — stops an inline
// retune from silently rescaling every overall score, the same protection the
// named exposure bands give their thresholds.
{
  const weightKeys = Object.keys(OVERALL_WEIGHTS).sort();
  const categoryKeys = [
    "copyClarity",
    "ctaProminence",
    "layoutBalance",
    "readability",
    "trustSignals",
    "visualHierarchy",
  ];
  assert.deepEqual(weightKeys, categoryKeys, "every category carries exactly one weight");

  const sum = Object.values(OVERALL_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `overall weights must sum to 1, got ${sum}`);

  const uniform = (n: number): CategoryScores => ({
    visualHierarchy: n,
    ctaProminence: n,
    copyClarity: n,
    readability: n,
    layoutBalance: n,
    trustSignals: n,
  });

  // Because the weights sum to 1, a uniform category score maps to itself —
  // which also proves the result can never escape the [0,100] input range.
  assert.equal(overallFromScores(uniform(100)), 100, "all-100 categories → overall 100");
  assert.equal(overallFromScores(uniform(0)), 0, "all-0 categories → overall 0");
  assert.equal(overallFromScores(uniform(50)), 50, "uniform 50 → overall 50");

  // A representative non-uniform mix matches the explicit weighted sum.
  const mixed: CategoryScores = {
    visualHierarchy: 80,
    ctaProminence: 40,
    copyClarity: 60,
    readability: 90,
    layoutBalance: 55,
    trustSignals: 30,
  };
  const expected = Math.round(
    80 * 0.18 + 40 * 0.22 + 60 * 0.15 + 90 * 0.2 + 55 * 0.15 + 30 * 0.1,
  );
  assert.equal(overallFromScores(mixed), expected, "weighted mix matches the explicit sum");
}

console.log("Heuristic overall-weight invariant tests passed.");
