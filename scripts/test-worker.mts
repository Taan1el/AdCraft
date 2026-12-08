import assert from "node:assert/strict";

import worker from "../apps/worker/src/index.ts";

const defaultImageBitmap = async () => ({ width: 1200, height: 600, close() {} });
Object.assign(globalThis, { createImageBitmap: defaultImageBitmap });

function uploadForm(adType?: FormDataEntryValue): FormData {
  const form = new FormData();
  form.set("file", new File([new Uint8Array([0])], "creative.png", { type: "image/png" }));
  if (adType !== undefined) form.set("adType", adType);
  return form;
}

async function analyze(form: FormData): Promise<Response> {
  return worker.fetch(
    new Request("https://worker.test/analyze", { method: "POST", body: form }),
    {},
  );
}

const validSignatures = [
  { type: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
  { type: "image/webp", bytes: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50] },
];

for (const { type, bytes } of validSignatures) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(bytes)], "creative", { type }));
  form.set("adType", "display_ad");
  assert.equal((await analyze(form)).status, 200, `${type} signature should be accepted`);
}

const missing = await analyze(uploadForm());
assert.equal(missing.status, 400);
assert.equal((await missing.json() as { error?: string }).error, "Invalid adType");

const fileField = new File(["display_ad"], "ad-type.txt", { type: "text/plain" });
const nonText = await analyze(uploadForm(fileField));
assert.equal(nonText.status, 400);
assert.equal((await nonText.json() as { error?: string }).error, "Invalid adType");

const emptyForm = new FormData();
emptyForm.set("file", new File([], "empty.png", { type: "image/png" }));
emptyForm.set("adType", "display_ad");
const empty = await analyze(emptyForm);
assert.equal(empty.status, 400);
assert.equal((await empty.json() as { error?: string }).error, "Uploaded file is empty");

// The 20MB upload cap is a DoS boundary: the worker rejects an oversized file
// with a 413 before reading its bytes or checking its signature, so a huge
// upload can't be used to force heavy work. One byte over the limit must trip
// it; the signature is deliberately junk to prove the size gate fires first.
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const tooLargeForm = new FormData();
tooLargeForm.set(
  "file",
  new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], "huge.png", { type: "image/png" }),
);
tooLargeForm.set("adType", "display_ad");
const tooLarge = await analyze(tooLargeForm);
assert.equal(tooLarge.status, 413);
assert.equal(
  (await tooLarge.json() as { error?: string }).error,
  "Uploaded file is too large",
);

const unsupportedForm = new FormData();
unsupportedForm.set("file", new File(["not an image"], "creative.txt", { type: "text/plain" }));
unsupportedForm.set("adType", "display_ad");
const unsupported = await analyze(unsupportedForm);
assert.equal(unsupported.status, 400);
assert.deepEqual(await unsupported.json(), {
  error: "Unsupported image type",
  allowed: ["image/png", "image/jpeg", "image/webp"],
});

const spoofedForm = new FormData();
spoofedForm.set(
  "file",
  new File([new Uint8Array([0xff, 0xd8, 0xff])], "creative.png", { type: "image/png" }),
);
spoofedForm.set("adType", "display_ad");
const spoofed = await analyze(spoofedForm);
assert.equal(spoofed.status, 400);
assert.equal(
  (await spoofed.json() as { error?: string }).error,
  "Uploaded file signature does not match its image type",
);

const unreadableForm = new FormData();
unreadableForm.set(
  "file",
  new File([new Uint8Array(validSignatures[0].bytes)], "broken.png", { type: "image/png" }),
);
unreadableForm.set("adType", "display_ad");
Object.assign(globalThis, { createImageBitmap: async () => { throw new Error("decode failed"); } });
const unreadable = await analyze(unreadableForm);
Object.assign(globalThis, { createImageBitmap: defaultImageBitmap });
assert.equal(unreadable.status, 400);
assert.equal(
  (await unreadable.json() as { error?: string }).error,
  "Uploaded file is not a readable image",
);

const tooManyPixelsForm = new FormData();
tooManyPixelsForm.set(
  "file",
  new File([new Uint8Array(validSignatures[0].bytes)], "huge-dimensions.png", { type: "image/png" }),
);
tooManyPixelsForm.set("adType", "display_ad");
Object.assign(globalThis, {
  createImageBitmap: async () => ({ width: 10_000, height: 5_000, close() {} }),
});
const tooManyPixels = await analyze(tooManyPixelsForm);
Object.assign(globalThis, { createImageBitmap: defaultImageBitmap });
assert.equal(tooManyPixels.status, 413);
assert.equal(
  (await tooManyPixels.json() as { error?: string }).error,
  "Uploaded image has too many pixels",
);

const corsResponse = await worker.fetch(
  new Request("https://worker.test/health", {
    headers: { origin: "https://client.test" },
  }),
  { ALLOWED_ORIGINS: " https://client.test/, https://client.test " },
);
assert.equal(corsResponse.status, 200);
assert.equal(corsResponse.headers.get("access-control-allow-origin"), "https://client.test");
assert.equal(corsResponse.headers.get("vary"), "origin");

// Config entries are origins, not URL prefixes. Canonicalize harmless spelling
// differences, but ignore paths, credentials, and non-HTTP schemes so a typo
// cannot silently widen or misstate the CORS policy.
const canonicalCors = await worker.fetch(
  new Request("https://worker.test/health", {
    headers: { origin: "https://client.test" },
  }),
  {
    ALLOWED_ORIGINS:
      "HTTPS://CLIENT.TEST:443/, https://client.test/app, https://user@client.test, javascript:alert(1)",
  },
);
assert.equal(canonicalCors.headers.get("access-control-allow-origin"), "https://client.test");

const pathOnlyCors = await worker.fetch(
  new Request("https://worker.test/health", {
    headers: { origin: "https://client.test" },
  }),
  { ALLOWED_ORIGINS: "https://client.test/app" },
);
assert.equal(pathOnlyCors.headers.get("access-control-allow-origin"), null);

// Each malformed entry class, in ISOLATION (no valid sibling to mask it), must
// be dropped — never normalized into an allowed origin by stripping the
// offending part. canonicalCors above mixes these with a valid entry, so a
// parser that silently reduced "https://user@client.test" to the bare origin
// would still pass there; only the sole-entry form proves the rejection. An
// entry carrying credentials, a query, or a fragment all share client.test's
// host, so a buggy normalize-and-keep would wrongly authorize that origin.
for (const badEntry of [
  "https://user:pass@client.test", // credentials
  "https://client.test?from=cache", // query string
  "https://client.test#section", // fragment
]) {
  const res = await worker.fetch(
    new Request("https://worker.test/health", {
      headers: { origin: "https://client.test" },
    }),
    { ALLOWED_ORIGINS: badEntry },
  );
  assert.equal(
    res.headers.get("access-control-allow-origin"),
    null,
    `malformed allowlist entry ${badEntry} must not authorize its host`,
  );
}

// An OPTIONS preflight short-circuits to 204 (no body) but must still carry the
// full CORS handshake: the echoed allow-origin for an allowed caller plus the
// method/header allowances a browser checks before sending the real POST.
const preflight = await worker.fetch(
  new Request("https://worker.test/analyze", {
    method: "OPTIONS",
    headers: { origin: "https://client.test" },
  }),
  { ALLOWED_ORIGINS: "https://client.test" },
);
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get("access-control-allow-origin"), "https://client.test");
assert.equal(preflight.headers.get("access-control-allow-methods"), "POST,OPTIONS");
assert.equal(preflight.headers.get("access-control-allow-headers"), "content-type");
// The preflight carries a positive max-age so the browser caches it and stops
// re-sending an OPTIONS before every /analyze POST.
const preflightMaxAge = Number(preflight.headers.get("access-control-max-age"));
assert.ok(
  Number.isInteger(preflightMaxAge) && preflightMaxAge > 0,
  "preflight must advertise a positive access-control-max-age",
);

const healthPreflight = await worker.fetch(
  new Request("https://worker.test/health", {
    method: "OPTIONS",
    headers: { origin: "https://client.test" },
  }),
  { ALLOWED_ORIGINS: "https://client.test" },
);
assert.equal(healthPreflight.status, 204);
assert.equal(healthPreflight.headers.get("access-control-allow-methods"), "GET,HEAD,OPTIONS");

const unknownPreflight = await worker.fetch(
  new Request("https://worker.test/nope", {
    method: "OPTIONS",
    headers: { origin: "https://client.test" },
  }),
  { ALLOWED_ORIGINS: "https://client.test" },
);
assert.equal(unknownPreflight.status, 404);
assert.equal((await unknownPreflight.json() as { error?: string }).error, "Not found");

// A non-preflight response does NOT advertise a preflight cache lifetime —
// access-control-max-age only has meaning on the OPTIONS response.
const nonPreflightCors = await worker.fetch(
  new Request("https://worker.test/health", { headers: { origin: "https://client.test" } }),
  { ALLOWED_ORIGINS: "https://client.test" },
);
assert.equal(nonPreflightCors.headers.get("access-control-max-age"), null);

// An origin that is NOT in ALLOWED_ORIGINS must never receive an
// access-control-allow-origin header (the browser then blocks the read), but
// the request itself still succeeds and the static method allowance is present.
const foreignOrigin = await worker.fetch(
  new Request("https://worker.test/health", {
    headers: { origin: "https://evil.test" },
  }),
  { ALLOWED_ORIGINS: "https://client.test" },
);
assert.equal(foreignOrigin.status, 200);
assert.equal(foreignOrigin.headers.get("access-control-allow-origin"), null);
assert.equal(foreignOrigin.headers.get("access-control-allow-methods"), "GET,POST,OPTIONS");
// The ACAO decision keys off the request Origin, so even a denied response must
// carry Vary: origin — otherwise a URL-keyed shared cache could hand this
// no-ACAO body to an allowed caller (or the reverse).
assert.equal(foreignOrigin.headers.get("vary"), "origin");

// A request with no Origin header still varies by origin (the header's absence
// is what selects the no-ACAO branch), so Vary: origin is emitted there too.
const noOrigin = await worker.fetch(
  new Request("https://worker.test/health"),
  { ALLOWED_ORIGINS: "https://client.test" },
);
assert.equal(noOrigin.status, 200);
assert.equal(noOrigin.headers.get("access-control-allow-origin"), null);
assert.equal(noOrigin.headers.get("vary"), "origin");

// A "*" entry allows any caller: the worker echoes the request's own origin
// (not a literal "*") so the response stays compatible with credentialed reads.
const wildcard = await worker.fetch(
  new Request("https://worker.test/health", {
    headers: { origin: "https://anywhere.test" },
  }),
  { ALLOWED_ORIGINS: "*" },
);
assert.equal(wildcard.status, 200);
assert.equal(wildcard.headers.get("access-control-allow-origin"), "https://anywhere.test");
assert.equal(wildcard.headers.get("vary"), "origin");

// An unknown route falls through to a JSON 404 (still wrapped in CORS), not an
// unhandled exception or an empty body.
const notFound = await worker.fetch(new Request("https://worker.test/nope"), {});
assert.equal(notFound.status, 404);
assert.equal((await notFound.json() as { error?: string }).error, "Not found");

// A known route with the wrong method is a 405 with an Allow header (RFC 9110),
// not a misleading 404 that implies the endpoint doesn't exist.
const wrongMethodAnalyze = await worker.fetch(
  new Request("https://worker.test/analyze", { method: "GET" }),
  {},
);
assert.equal(wrongMethodAnalyze.status, 405);
assert.equal(wrongMethodAnalyze.headers.get("allow"), "POST, OPTIONS");
assert.equal(
  (await wrongMethodAnalyze.json() as { error?: string }).error,
  "Method not allowed",
);

const wrongMethodHealth = await worker.fetch(
  new Request("https://worker.test/health", { method: "POST" }),
  {},
);
assert.equal(wrongMethodHealth.status, 405);
assert.equal(wrongMethodHealth.headers.get("allow"), "GET, HEAD, OPTIONS");

// A HEAD probe on /health (how many uptime monitors check) is a 200 with no
// body, sharing the GET's headers, rather than a bogus 404.
const headHealth = await worker.fetch(
  new Request("https://worker.test/health", { method: "HEAD" }),
  {},
);
assert.equal(headHealth.status, 200);
assert.equal(await headHealth.text(), "");
assert.ok(
  (headHealth.headers.get("content-type") || "").includes("application/json"),
  "HEAD /health should carry the GET's content-type",
);

// /analyze rejects a non-multipart body up front, before touching formData(),
// so a mislabeled JSON post gets a clear 400 rather than a parse failure.
const nonMultipart = await worker.fetch(
  new Request("https://worker.test/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  }),
  {},
);
assert.equal(nonMultipart.status, 400);
assert.equal(
  (await nonMultipart.json() as { error?: string }).error,
  "Expected multipart/form-data",
);

// The success path returns a rich critique object, but the checks above only
// assert its status. Pin the response invariants so a drift in the scoring or
// issue/recommendation builders (an out-of-range score, a NaN metric, a dropped
// default recommendation) can't ship a 200 with a malformed body.
const okForm = new FormData();
okForm.set(
  "file",
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "creative.png", {
    type: "image/png",
  }),
);
okForm.set("adType", "display_ad");
const okRes = await analyze(okForm);
assert.equal(okRes.status, 200);

type AnalyzeBody = {
  analysisId: string;
  overallScore: number;
  categoryScores: Record<string, number>;
  metrics: Record<string, number>;
  issues: unknown[];
  recommendations: unknown[];
  annotations: unknown[];
};
const body = (await okRes.json()) as AnalyzeBody;

// analysisId carries its "analysis_" prefix so clients can tell it apart from
// issue/rec/annotation ids, which share the same uuid tail.
assert.ok(body.analysisId.startsWith("analysis_"), "analysisId should be prefixed");

const isPercent = (n: unknown): boolean =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100;
assert.ok(isPercent(body.overallScore), "overallScore must be an integer 0..100");
for (const [key, value] of Object.entries(body.categoryScores)) {
  assert.ok(isPercent(value), `categoryScore ${key}=${value} must be an integer 0..100`);
}

// Metrics are clamped ratios: finite and within [0, 1], never NaN.
for (const [key, value] of Object.entries(body.metrics)) {
  assert.ok(
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1,
    `metric ${key}=${value} must be a finite ratio in [0, 1]`,
  );
}

assert.ok(Array.isArray(body.issues), "issues must be an array");
assert.ok(Array.isArray(body.annotations), "annotations must be an array");

// Annotation boxes overlay the uploaded image, so their normalized coordinates
// must stay inside it: x/y/w/h in [0, 1] with x+w <= 1 and y+h <= 1, and a
// non-empty box (w, h > 0). The local heuristic path and the Python API both
// enforce this invariant; pin it on the worker too so a future box tweak can't
// ship coordinates that render outside the creative (or an empty box). The
// success path above decodes a 1200x600 image, so at least one box is present.
type Box = { id: string; type: string; label: string; x: number; y: number; w: number; h: number };
assert.ok(body.annotations.length >= 1, "a decodable image should yield at least one annotation box");
for (const raw of body.annotations) {
  const box = raw as Box;
  assert.equal(box.type, "box", `annotation ${box.id} must be a box`);
  assert.ok(typeof box.label === "string" && box.label.length > 0, `annotation ${box.id} needs a label`);
  const within01 = (n: unknown): boolean => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
  for (const [key, value] of [["x", box.x], ["y", box.y], ["w", box.w], ["h", box.h]] as const) {
    assert.ok(within01(value), `annotation ${box.id} ${key}=${value} must be a ratio in [0, 1]`);
  }
  assert.ok(box.w > 0 && box.h > 0, `annotation ${box.id} must be a non-empty box`);
  assert.ok(box.x + box.w <= 1 + 1e-9, `annotation ${box.id} overflows the right edge (x+w=${box.x + box.w})`);
  assert.ok(box.y + box.h <= 1 + 1e-9, `annotation ${box.id} overflows the bottom edge (y+h=${box.y + box.h})`);
}
// The builder guarantees at least one recommendation even when no issue fires.
assert.ok(
  Array.isArray(body.recommendations) && body.recommendations.length >= 1,
  "recommendations must always include at least one entry",
);

// The success path above decodes a comfortably sized 1200x600 creative, so its
// issue/recommendation builder fires none of the size- or aspect-driven
// branches — every issue above comes from the default recommendation fallback.
// Drive those branches by swapping the decoded dimensions the worker sees.
type Tagged = { category: string; severity?: string; priority?: string; title: string };

async function analyzeWithSize(
  adType: string,
  size: { width: number; height: number },
): Promise<AnalyzeBody> {
  Object.assign(globalThis, { createImageBitmap: async () => ({ ...size, close() {} }) });
  try {
    const form = new FormData();
    form.set(
      "file",
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "creative.png", {
        type: "image/png",
      }),
    );
    form.set("adType", adType);
    const res = await analyze(form);
    assert.equal(res.status, 200, `${adType} ${size.width}x${size.height} should analyze`);
    return (await res.json()) as AnalyzeBody;
  } finally {
    Object.assign(globalThis, { createImageBitmap: defaultImageBitmap });
  }
}

// A sub-600x400 creative trips the "resolution is quite small" branch: a
// high-severity readability issue paired with a high-priority re-export rec.
const smallBody = await analyzeWithSize("display_ad", { width: 480, height: 320 });
const smallIssues = smallBody.issues as Tagged[];
const smallRecs = smallBody.recommendations as Tagged[];
assert.ok(
  smallIssues.some((i) => i.category === "readability" && i.severity === "high"),
  "a small creative must raise a high-severity readability issue",
);
assert.ok(
  smallRecs.some((r) => r.category === "readability" && r.priority === "high"),
  "a small creative must recommend re-exporting at higher resolution",
);

// A wide social_ad (aspect > 1.7) exercises the social-ad aspect penalty, a
// different scoring branch from the display_ad success path above. It should
// still return a well-formed, in-range critique.
const wideSocial = await analyzeWithSize("social_ad", { width: 1600, height: 500 });
assert.ok(isPercent(wideSocial.overallScore), "wide social_ad overallScore must be an integer 0..100");
for (const [key, value] of Object.entries(wideSocial.categoryScores)) {
  assert.ok(isPercent(value), `wide social_ad categoryScore ${key}=${value} must be 0..100`);
}
assert.ok(
  Array.isArray(wideSocial.recommendations) && wideSocial.recommendations.length >= 1,
  "wide social_ad must still carry at least one recommendation",
);

// Every form above uploads a tiny file, so bytes-per-megapixel stays low and
// densityHint collapses to 0 — the density-gated issue branches never fire. A
// realistic creative is a large file over modest dimensions; drive that to
// cover the two branches the small-file paths miss: the "busy layout" issue
// (visualDensity > 0.78) and the email_hero "more padding" issue
// (whitespaceRatio < 0.18).
async function analyzeDense(
  adType: string,
  size: { width: number; height: number },
  bytes: number,
): Promise<AnalyzeBody> {
  const buf = new Uint8Array(bytes);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); // PNG signature in the first bytes
  Object.assign(globalThis, { createImageBitmap: async () => ({ ...size, close() {} }) });
  try {
    const form = new FormData();
    form.set("file", new File([buf], "dense.png", { type: "image/png" }));
    form.set("adType", adType);
    const res = await analyze(form);
    assert.equal(res.status, 200, `${adType} dense ${bytes}B should analyze`);
    return (await res.json()) as AnalyzeBody;
  } finally {
    Object.assign(globalThis, { createImageBitmap: defaultImageBitmap });
  }
}

// ~1.2MB over a 1200x600 (0.72MP) creative → ~1.67M bytes/MP, so densityHint
// saturates at 1: visualDensity = 0.85 (> 0.78) and whitespaceRatio = 0.16
// (< 0.18). 1200x600 clears the sub-600x400 small-resolution gate, so these are
// the only extra issue branches it trips.
const denseDisplay = await analyzeDense("display_ad", { width: 1200, height: 600 }, 1_200_000);
assert.ok(
  denseDisplay.metrics.visualDensity > 0.78,
  `a dense creative should push visualDensity past 0.78 (got ${denseDisplay.metrics.visualDensity})`,
);
const denseDisplayIssues = denseDisplay.issues as Tagged[];
assert.ok(
  denseDisplayIssues.some((i) => i.category === "visualHierarchy" && i.severity === "medium"),
  "a dense creative must raise a medium visual-hierarchy 'busy layout' issue",
);
assert.ok(
  (denseDisplay.recommendations as Tagged[]).some(
    (r) => r.category === "visualHierarchy" && r.priority === "medium",
  ),
  "the busy-layout issue must pair with a simplify-the-message recommendation",
);

// The same density on an email_hero additionally trips the layoutBalance
// padding branch, which is gated on both adType and the sub-0.18 whitespace.
const denseEmail = await analyzeDense("email_hero", { width: 1200, height: 600 }, 1_200_000);
assert.ok(
  denseEmail.metrics.whitespaceRatio < 0.18,
  `a dense email_hero should drop whitespaceRatio below 0.18 (got ${denseEmail.metrics.whitespaceRatio})`,
);
const denseEmailIssues = denseEmail.issues as Tagged[];
assert.ok(
  denseEmailIssues.some((i) => i.category === "layoutBalance" && i.severity === "low"),
  "a dense email_hero must raise a low-severity layout-balance padding issue",
);

// A multipart POST that carries a valid adType but no `file` field reaches the
// blob-like check and must be rejected with a specific 400, not treated as a
// readable upload. Covers the "Missing file" branch, which the type/size/empty
// checks above all skip because they already have a file to inspect.
const noFileForm = new FormData();
noFileForm.set("adType", "display_ad");
const noFile = await analyze(noFileForm);
assert.equal(noFile.status, 400);
assert.equal((await noFile.json() as { error?: string }).error, "Missing file");

// A body that announces multipart/form-data but is not parseable makes
// req.formData() throw; the handler must turn that into a clean 400 rather than
// letting the exception surface as a 500. Distinct from the non-multipart case
// above, which is rejected before formData() is ever called.
const malformed = await worker.fetch(
  new Request("https://worker.test/analyze", {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=zzz" },
    body: "not-a-real-multipart-payload",
  }),
  {},
);
assert.equal(malformed.status, 400);
assert.equal(
  (await malformed.json() as { error?: string }).error,
  "Malformed multipart form data",
);

// A POST with no Content-Type header at all leaves `req.headers.get` returning
// null; the `|| ""` fallback must still route it to the same up-front rejection
// as a mislabeled body instead of throwing on a null `.toLowerCase()`.
const noContentType = await worker.fetch(
  new Request("https://worker.test/analyze", { method: "POST" }),
  {},
);
assert.equal(noContentType.status, 400);
assert.equal(
  (await noContentType.json() as { error?: string }).error,
  "Expected multipart/form-data",
);

// layoutBalance is driven solely by the per-ad-type aspect penalty
// (clamp01(0.74 - aspectPenalty), rounded to a percent), so it pins each
// penalty branch exactly, independent of file size or density. The success
// paths above only exercise social_ad's wide penalty and no-penalty shapes;
// landing_hero is never analyzed at all, and the display_ad / email_hero /
// landing_hero narrow-aspect penalties never fire. Drive each branch and its
// no-penalty counterpart, and assert the resulting layoutBalance.
const aspectCases: Array<{
  adType: string;
  size: { width: number; height: number };
  layoutBalance: number;
  note: string;
}> = [
  // display_ad: penalty 0.04 when aspect < 1.2 → 0.70; else 0.74.
  { adType: "display_ad", size: { width: 700, height: 650 }, layoutBalance: 70, note: "narrow display_ad" },
  { adType: "display_ad", size: { width: 1200, height: 600 }, layoutBalance: 74, note: "wide display_ad" },
  // landing_hero: penalty 0.06 when aspect < 1.3 → 0.68; else 0.74. This ad
  // type was previously never analyzed by any test.
  { adType: "landing_hero", size: { width: 1000, height: 800 }, layoutBalance: 68, note: "narrow landing_hero" },
  { adType: "landing_hero", size: { width: 1600, height: 600 }, layoutBalance: 74, note: "wide landing_hero" },
  // email_hero: penalty 0.08 when aspect < 2.0 → 0.66; else 0.74.
  { adType: "email_hero", size: { width: 1200, height: 700 }, layoutBalance: 66, note: "narrow email_hero" },
  { adType: "email_hero", size: { width: 1200, height: 600 }, layoutBalance: 74, note: "wide email_hero" },
  // social_ad: penalty 0.06 when aspect > 1.7 → 0.68; else 0.74.
  { adType: "social_ad", size: { width: 1600, height: 500 }, layoutBalance: 68, note: "wide social_ad" },
  { adType: "social_ad", size: { width: 800, height: 800 }, layoutBalance: 74, note: "square social_ad" },
];
for (const { adType, size, layoutBalance, note } of aspectCases) {
  const b = await analyzeWithSize(adType, size);
  assert.equal(
    b.categoryScores.layoutBalance,
    layoutBalance,
    `${note} (${size.width}x${size.height}) should score layoutBalance ${layoutBalance}, got ${b.categoryScores.layoutBalance}`,
  );
}

// trustSignals is driven solely by the >2.5MB "huge file" penalty
// (clamp01(0.68 - hugePenalty*0.5), rounded): 63 when the upload clears 2.5MB,
// 68 otherwise. Every other form is tiny, and the oversized form is rejected at
// 413 before scoring, so no test had ever pushed a large-but-accepted file
// through the scorer. Hold adType and dimensions fixed so only the byte size
// moves the score.
const hugeFile = await analyzeDense("display_ad", { width: 1200, height: 600 }, 3_000_000);
assert.equal(
  hugeFile.categoryScores.trustSignals,
  63,
  `a >2.5MB upload should trip the trust penalty (got ${hugeFile.categoryScores.trustSignals})`,
);
const smallFile = await analyzeWithSize("display_ad", { width: 1200, height: 600 });
assert.equal(
  smallFile.categoryScores.trustSignals,
  68,
  `a sub-2.5MB upload keeps the full trust score (got ${smallFile.categoryScores.trustSignals})`,
);

console.log("Worker request and CORS tests passed.");
