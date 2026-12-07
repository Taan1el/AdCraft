import assert from "node:assert/strict";

import { buildStorageObjectKey } from "../apps/web/lib/storage-key.ts";

// The leading path segment is the RLS boundary: the `ads` bucket authorizes
// access by matching the first folder against auth.uid(). Pin that the user id
// is the first segment, verbatim, so a future edit to the key format can't
// silently move uploads out of the owner's namespace (and past RLS).
const key = buildStorageObjectKey("user-123", "png", 1700000000000, "abc123");
assert.equal(key, "user-123/1700000000000-abc123.png", "key must be userId/<ts>-<rand>.<ext>");
assert.equal(key.split("/")[0], "user-123", "first path segment must be the user id");
assert.equal(key.split("/").length, 2, "key must have exactly one path separator (one namespace folder)");

// The extension is appended as given (imageExtension already validated it) and
// is the final suffix after the last dot.
const webp = buildStorageObjectKey("u", "webp", 42, "zzzzzz");
assert.equal(webp, "u/42-zzzzzz.webp");
assert.ok(webp.endsWith(".webp"), "key must end with the provided extension");

// A UUID user id (the real shape) is preserved verbatim, including its own
// hyphens, and still yields exactly one namespace folder — the hyphens in the
// uuid must not be mistaken for path separators.
const uuid = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const uuidKey = buildStorageObjectKey(uuid, "jpeg", 1, "q1w2e3");
assert.equal(uuidKey.split("/")[0], uuid, "a uuid user id must survive intact as the namespace folder");
assert.equal(uuidKey.split("/").length, 2, "uuid hyphens must not introduce extra path folders");

// Two uploads from the same user in the same millisecond must not collide: the
// random suffix is what separates them, so a different suffix yields a
// different key even with an identical timestamp.
const a = buildStorageObjectKey("u", "png", 1700000000000, "aaaaaa");
const b = buildStorageObjectKey("u", "png", 1700000000000, "bbbbbb");
assert.notEqual(a, b, "same-ms uploads must differ by their random suffix");

// The default now/suffix path still produces a well-formed, correctly
// namespaced key (no injected args), so production calls that pass only
// userId + ext keep the RLS-safe shape.
const live = buildStorageObjectKey("owner", "png");
assert.equal(live.split("/")[0], "owner", "default-arg key must still be namespaced by the user id");
assert.match(
  live,
  /^owner\/\d+-[a-z0-9]+\.png$/,
  "default-arg key must be owner/<ms-timestamp>-<base36-suffix>.png",
);

console.log("web storage-key tests passed.");
