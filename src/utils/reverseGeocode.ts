/**
 * تسمية المنطقة/الحي/الشارع من الإحداثيات (طلب يوسف 2026-12-18 16:10):
 * «يجيب التسمية بتاعت الإحداثيات اللي موجودة في الملف ويحطها في اسم
 * الحي... اسم الشارع واسم الحي... مثلًا الغزالة، المخطط».
 *
 * Google Maps reverse geocoding needs a paid API key, and everything
 * must stay free with no key — so this uses OpenStreetMap Nominatim
 * (free, no key, Arabic names via accept-language=ar). Its usage
 * policy allows at most 1 request/second: requests are queued with
 * spacing and cached by rounded coordinates (~100m grid), so a whole
 * district costs a handful of calls, not one per meter.
 *
 * Naming is a PROPOSAL only: Youssef approves before anything is
 * written, and a manually edited district/street is never overwritten.
 */
import type { CustomerRecord } from './customerInfoTemplate';

export interface PlaceNames {
  /** الحي / المنطقة (suburb/neighbourhood/city district). */
  district: string;
  /** اسم الشارع (road). */
  street: string;
  /** البلدة/المدينة (الغزالة…) for display context. */
  area: string;
  display: string;
}

const clean = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Parse a Nominatim reverse response into district/street/area. */
export function parseNominatimPlace(data: unknown): PlaceNames | null {
  const d = (data ?? {}) as { address?: Record<string, unknown>; display_name?: unknown; name?: unknown };
  const a = d.address ?? {};
  const street = clean(a.road) || clean(a.pedestrian) || clean(a.path);
  const district =
    clean(a.suburb) || clean(a.neighbourhood) || clean(a.city_district) ||
    clean(a.quarter) || clean(a.borough) || clean(a.hamlet);
  const area =
    clean(a.city) || clean(a.town) || clean(a.village) ||
    clean(a.municipality) || clean(a.county) || clean(a.province) || clean(a.state_district);
  if (!district && !street && !area) return null;
  return {
    // No named district on the map: fall back to the town/area name
    // (الغزالة) so the district field still gets the map's naming.
    district: district || area,
    street,
    area,
    display: clean(d.display_name),
  };
}

export const placeCacheKey = (lat: number, lng: number): string =>
  `${lat.toFixed(3)},${lng.toFixed(3)}`;

const cache = new Map<string, PlaceNames | null>();
let queue: Promise<unknown> = Promise.resolve();
let lastCallAt = 0;

export type PlaceFetcher = (url: string) => Promise<unknown>;

const defaultFetcher: PlaceFetcher = async (url) => {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

/**
 * Reverse-geocode one point (Arabic names). Cached + rate-limited to
 * Nominatim's 1 req/s policy. Returns null when the map has no name
 * there; throws only on network/HTTP failure so callers can say so.
 */
export function reverseGeocodePlace(
  lat: number,
  lng: number,
  fetcher: PlaceFetcher = defaultFetcher,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<PlaceNames | null> {
  const key = placeCacheKey(lat, lng);
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  const run = async (): Promise<PlaceNames | null> => {
    if (cache.has(key)) return cache.get(key) ?? null;
    const wait = Math.max(0, lastCallAt + 1100 - Date.now());
    if (wait) await sleep(wait);
    lastCallAt = Date.now();
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=ar`;
    const place = parseNominatimPlace(await fetcher(url));
    cache.set(key, place);
    return place;
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

export interface PlaceProposal {
  key: string;
  customerName: string;
  meterId: string;
  currentDistrict: string;
  currentStreet: string;
  proposedDistrict: string;
  proposedStreet: string;
  area: string;
  /** Manual values are shown but never proposed for overwrite. */
  districtLocked: boolean;
  streetLocked: boolean;
}

/** Only fetch map labels for records with at least one empty name field. */
export function needsMapPlaceNames(record: Pick<CustomerRecord, 'district' | 'street'>): boolean {
  return !record.district.trim() || !record.street.trim();
}

/** Build the approval proposal for one record; null = nothing to change. */
export function placeProposalFor(record: CustomerRecord, place: PlaceNames | null, fillOnly = false): PlaceProposal | null {
  if (!place) return null;
  const districtLocked = Boolean(record.district.trim() && (record.districtManual || fillOnly));
  const streetLocked = Boolean(record.street.trim() && (record.streetManual || fillOnly));
  const proposedDistrict = districtLocked ? record.district : (place.district || record.district);
  const proposedStreet = streetLocked ? record.street : (place.street || record.street);
  if (proposedDistrict === record.district && proposedStreet === record.street) return null;
  if (!proposedDistrict && !proposedStreet) return null;
  return {
    key: record.key,
    customerName: record.customerName,
    meterId: record.meterId,
    currentDistrict: record.district,
    currentStreet: record.street,
    proposedDistrict,
    proposedStreet,
    area: place.area,
    districtLocked,
    streetLocked,
  };
}

/**
 * Apply APPROVED proposals only. Approved map naming becomes
 * manual-protected, so later imports never overwrite it; locked
 * (hand-edited) fields stay untouched even if a proposal sneaks in.
 */
export function applyPlaceProposals(
  records: CustomerRecord[],
  proposals: PlaceProposal[],
  approvedKeys: Set<string>,
): { records: CustomerRecord[]; changed: number } {
  const byKey = new Map(proposals.filter((p) => approvedKeys.has(p.key)).map((p) => [p.key, p]));
  if (!byKey.size) return { records, changed: 0 };
  let changed = 0;
  const now = new Date().toISOString();
  const next = records.map((r) => {
    const p = byKey.get(r.key);
    if (!p) return r;
    const patch: Partial<CustomerRecord> = {};
    if (!p.districtLocked && !r.districtManual && r.district === p.currentDistrict && p.proposedDistrict && p.proposedDistrict !== r.district) {
      patch.district = p.proposedDistrict;
      patch.districtManual = true;
    }
    if (!p.streetLocked && !r.streetManual && r.street === p.currentStreet && p.proposedStreet && p.proposedStreet !== r.street) {
      patch.street = p.proposedStreet;
      patch.streetManual = true;
    }
    if (!Object.keys(patch).length) return r;
    changed += 1;
    return { ...r, ...patch, updatedAt: now };
  });
  return { records: changed ? next : records, changed };
}
