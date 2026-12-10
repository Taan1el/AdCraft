import assert from "node:assert/strict";

import {
  containedImageRect,
  placeAnnotationBoxes,
  type ImgRect,
} from "../apps/web/lib/preview-geometry.ts";
import type { Annotation } from "../apps/web/lib/types.ts";

// A wide image letterboxed inside a taller-than-it element: the picture fills
// the width and is centered vertically, leaving equal bars top and bottom. The
// contained rect must describe that picture, not the element — the exact bug the
// comment in preview-geometry.ts calls out (boxes floating into the gap).
{
  const rect = containedImageRect(
    400, // naturalWidth
    200, // naturalHeight (2:1)
    { left: 0, top: 0, width: 400, height: 400 }, // element is square
    { left: 0, top: 0 },
  );
  assert.ok(rect);
  assert.equal(rect.w, 400);
  assert.equal(rect.h, 200);
  assert.equal(rect.left, 0);
  // (400 - 200) / 2 = 100px bar above the picture.
  assert.equal(rect.top, 100);
}

// A tall image inside a wide element: bars on the left and right instead.
{
  const rect = containedImageRect(
    200,
    400, // 1:2
    { left: 0, top: 0, width: 400, height: 400 },
    { left: 0, top: 0 },
  );
  assert.ok(rect);
  assert.equal(rect.w, 200);
  assert.equal(rect.h, 400);
  assert.equal(rect.left, 100); // (400 - 200) / 2
  assert.equal(rect.top, 0);
}

// The element's position is relative to the wrap origin: a non-zero wrap offset
// is subtracted so the rect stays in the overlay's coordinate space.
{
  const rect = containedImageRect(
    100,
    100,
    { left: 30, top: 50, width: 100, height: 100 },
    { left: 10, top: 20 },
  );
  assert.ok(rect);
  assert.equal(rect.left, 20); // 30 - 10, no letterbox for a square-in-square
  assert.equal(rect.top, 30); // 50 - 20
}

// Before the image reports a usable natural size, there is nothing to place.
{
  assert.equal(
    containedImageRect(0, 0, { left: 0, top: 0, width: 100, height: 100 }, { left: 0, top: 0 }),
    null,
  );
  assert.equal(
    containedImageRect(100, 0, { left: 0, top: 0, width: 100, height: 100 }, { left: 0, top: 0 }),
    null,
  );
  assert.equal(
    containedImageRect(
      Number.NaN,
      100,
      { left: 0, top: 0, width: 100, height: 100 },
      { left: 0, top: 0 },
    ),
    null,
  );
}

// placeAnnotationBoxes maps normalized (0..1) coordinates onto a contained rect.
{
  const imgRect: ImgRect = { w: 200, h: 100, left: 10, top: 20 };
  const annotations: Annotation[] = [
    { id: "a", type: "box", label: "Focus", x: 0.1, y: 0.2, w: 0.5, h: 0.25 },
  ];
  const [box] = placeAnnotationBoxes(annotations, imgRect);
  assert.equal(box.id, "a");
  assert.equal(box.label, "Focus");
  assert.equal(box.left, 10 + 0.1 * 200); // 30
  assert.equal(box.top, 20 + 0.2 * 100); // 40
  assert.equal(box.width, 0.5 * 200); // 100
  assert.equal(box.height, 0.25 * 100); // 25
}

// Non-box annotations are ignored, and a null rect yields no boxes at all.
{
  const imgRect: ImgRect = { w: 200, h: 100, left: 0, top: 0 };
  const annotations = [
    { id: "a", type: "box", label: "Keep", x: 0, y: 0, w: 1, h: 1 },
    { id: "b", type: "point", label: "Drop", x: 0.5, y: 0.5, w: 0, h: 0 },
  ] as unknown as Annotation[];
  const placed = placeAnnotationBoxes(annotations, imgRect);
  assert.equal(placed.length, 1);
  assert.equal(placed[0].id, "a");
  assert.deepEqual(placeAnnotationBoxes(annotations, null), []);
}

console.log("web preview-geometry: ok");
