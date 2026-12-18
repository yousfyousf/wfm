/**
 * Swapped lat/lng detection + correction (Youssef 2026-12-18):
 * some coordinates landed in another country because latitude and
 * longitude were read in reverse. Every coordinate in this app is
 * inside Saudi Arabia, so when a point falls outside the Saudi
 * bounding box but swapping lat/lng puts it inside, the pair was
 * reversed and is corrected (and flagged `corrected`).
 *
 * Saudi ranges are disjoint (lat 16–32.5, lng 34.5–55.7), so a
 * swapped pair is unambiguous. Points already inside are untouched;
 * points outside both ways are left as-is (still suspicious, never
 * silently moved). A coordinate Youssef confirmed manually must
 * never be auto-corrected — callers pass `manual` to protect it.
 */

export const SAUDI_BOUNDS = {
  latMin: 16,
  latMax: 32.5,
  lngMin: 34.5,
  lngMax: 55.7,
} as const;

export function isInsideSaudi(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= SAUDI_BOUNDS.latMin && lat <= SAUDI_BOUNDS.latMax &&
    lng >= SAUDI_BOUNDS.lngMin && lng <= SAUDI_BOUNDS.lngMax
  );
}

export interface NormalizedCoords {
  lat: number;
  lng: number;
  /** True when lat/lng arrived swapped and were corrected. */
  corrected: boolean;
  /** True when the (possibly corrected) point is inside Saudi Arabia. */
  insideSaudi: boolean;
}

/**
 * Correct a reversed lat/lng pair. `manual: true` (a coordinate
 * Youssef edited/confirmed himself) is returned untouched — it may
 * only change through an explicit proposal he approves.
 */
export function normalizeSaudiCoords(
  lat: number,
  lng: number,
  opts?: { manual?: boolean }
): NormalizedCoords {
  if (opts?.manual) {
    return { lat, lng, corrected: false, insideSaudi: isInsideSaudi(lat, lng) };
  }
  if (isInsideSaudi(lat, lng)) {
    return { lat, lng, corrected: false, insideSaudi: true };
  }
  if (isInsideSaudi(lng, lat)) {
    return { lat: lng, lng: lat, corrected: true, insideSaudi: true };
  }
  return { lat, lng, corrected: false, insideSaudi: false };
}
