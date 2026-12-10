import type { Annotation } from "@/lib/types";

// Pure overlay geometry for the annotated preview, kept free of the DOM so it
// can be unit-tested directly under Node's native TypeScript execution (the same
// way lib/aggregates.ts is), rather than only through the React component that
// reads getBoundingClientRect. AnnotatedPreview stays a thin adapter: it reads
// the live rects and hands plain numbers to the functions below.

export type ImgRect = { w: number; h: number; left: number; top: number };

export type PlacedBox = {
  id: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
};

type Rect = { left: number; top: number; width: number; height: number };

// The image renders with object-contain, so it is letterboxed inside its
// element: the visible picture is scaled to fit and centered, leaving bars on
// the long axis. Annotation coordinates are normalized to the *image*, so
// overlay boxes must be placed against that contained picture — not the element
// box. Placing against the element box floats every box into the letterbox gap
// whenever the image's aspect ratio differs from the element's.
//
// Given the image's natural size, the element's rendered rect, and the wrap's
// origin, return the contained picture's rect relative to `wrap`, or null before
// the image has reported a usable natural size.
export function containedImageRect(
  naturalWidth: number,
  naturalHeight: number,
  imgRect: Rect,
  wrapOrigin: { left: number; top: number },
): ImgRect | null {
  if (!naturalWidth || !naturalHeight) return null;
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) return null;
  const scale = Math.min(imgRect.width / naturalWidth, imgRect.height / naturalHeight);
  const contentW = naturalWidth * scale;
  const contentH = naturalHeight * scale;
  return {
    w: contentW,
    h: contentH,
    left: imgRect.left - wrapOrigin.left + (imgRect.width - contentW) / 2,
    top: imgRect.top - wrapOrigin.top + (imgRect.height - contentH) / 2,
  };
}

// Map normalized (0..1) box annotations onto the contained picture rect. Only
// `type === "box"` annotations are placed; anything else is ignored. Returns an
// empty list before the picture rect is known so the caller can render nothing
// rather than guess.
export function placeAnnotationBoxes(
  annotations: Annotation[],
  imgRect: ImgRect | null,
): PlacedBox[] {
  if (!imgRect) return [];
  return annotations
    .filter((a) => a.type === "box")
    .map((a) => ({
      id: a.id,
      label: a.label,
      left: imgRect.left + a.x * imgRect.w,
      top: imgRect.top + a.y * imgRect.h,
      width: a.w * imgRect.w,
      height: a.h * imgRect.h,
    }));
}
