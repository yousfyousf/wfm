/**
 * Universal meter index (Youssef 2026-12-18): registered reports hold
 * meter numbers that never showed in «بحث العدادات». Every template's
 * stored data (reports, customers, quantities, any custom template) is
 * scanned for meter numbers and gathered into meter search, so any
 * meter he looks up is found with where it came from.
 *
 * Validation rule from Youssef: a meter number is exactly 8 digits.
 * Extraction therefore only accepts standalone 8-digit groups (not part
 * of a longer number, not a date 20xxxxxx, not coordinates/phones).
 */

export const isValidMeterNumber = (value: string | null | undefined): boolean =>
  /^\d{8}$/.test(String(value || '').trim());

/** All standalone 8-digit meter numbers inside a text value. */
export function extractMeterNumbers(text: unknown): string[] {
  if (typeof text !== 'string' || text.length < 8) return [];
  if (text.startsWith('data:')) return []; // photo payloads, never scan
  const out: string[] = [];
  for (const m of text.matchAll(/(?<!\d)(\d{8})(?!\d)/g)) {
    const n = m[1];
    if (/^20\d{6}$/.test(n)) continue; // a date, not a meter
    if (/^0{8}$/.test(n)) continue;
    out.push(n);
  }
  return out;
}

export interface MeterIndexSource {
  /** Human label of where the meter was found (template/source). */
  source: string;
  /** Short context (report type/location/customer…) when available. */
  context: string;
}

export interface MeterIndexEntry {
  meterNumber: string;
  sources: MeterIndexSource[];
}

const MAX_SOURCES_PER_METER = 12;

/**
 * Scan an arbitrary stored value (records array, template state…)
 * recursively for meter numbers. Strings only; image data URLs and
 * known non-meter fields (phones, ids, dates) are skipped by key.
 */
export function scanValueForMeters(
  value: unknown,
  source: string,
  index: Map<string, MeterIndexEntry>,
  context = '',
  depth = 0,
): void {
  if (depth > 6 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    for (const meter of extractMeterNumbers(value)) {
      let entry = index.get(meter);
      if (!entry) { entry = { meterNumber: meter, sources: [] }; index.set(meter, entry); }
      if (entry.sources.length < MAX_SOURCES_PER_METER &&
          !entry.sources.some((s) => s.source === source && s.context === context)) {
        entry.sources.push({ source, context });
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) scanValueForMeters(item, source, index, context, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const ctx = context || [obj.reportType, obj.location, obj.customerName, obj.name, obj.label]
      .filter((v) => typeof v === 'string' && v.trim())
      .slice(0, 2)
      .join(' · ');
    for (const [key, v] of Object.entries(obj)) {
      if (/dataurl|avatar|phone|mobile|national|birth|password|token|hash/i.test(key)) continue;
      if (/^(photos|photo|image|beforeImage|afterImage)$/i.test(key)) continue; // payloads, not file names
      scanValueForMeters(v, source, index, ctx, depth + 1);
    }
  }
}

/** Friendly source label for a stored-data key. */
export function meterSourceLabelForKey(key: string): string {
  if (key.includes('customer_info')) return 'قالب بيانات العملاء والعدادات';
  if (key.includes('meter_registry')) return 'قائمة بحث العدادات المسجلة';
  if (key.includes('reports')) return 'البلاغات المسجلة';
  if (key.includes('flowmeter') || key.includes('quantit') || key.includes('pumping')) return 'قالب كميات المياه';
  if (key.includes('template')) return 'قالب آخر';
  return 'بيانات البرنامج';
}
