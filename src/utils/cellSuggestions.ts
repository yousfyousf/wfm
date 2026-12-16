/**
 * اقتراحات الخلايا/الحقول من البيانات الفعلية فقط.
 *
 * القاعدة: لا قيمة مخترعة أبداً — كل اقتراح سبق تسجيله في نفس العمود/الحقل
 * (بيانات حالية أو مستوردة من Excel بعد حفظها في السجلات/الشبكة).
 * الترتيب: الأكثر تكراراً أولاً، وعند التساوي الأحدث أولاً؛ وعند الكتابة
 * تتقدم المطابقات التي تبدأ بما كتبه المستخدم على التي تحتويه في المنتصف.
 */

export interface SuggestionEntry {
  value: unknown;
  /** طابع زمني (ms) لحداثة القيمة إن توفر؛ الأكبر = الأحدث. */
  timestamp?: number;
}

export function normalizeSuggestionKey(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[ً-ٰٟ]/g, '') // تشكيل عربي
    .toLowerCase();
}

interface RankedCandidate {
  value: string;
  count: number;
  /** ترتيب آخر ظهور في المدخلات (الأكبر = الأحدث عند غياب الطوابع). */
  lastIndex: number;
  lastTimestamp: number;
}

/**
 * يجمع قيماً فريدة مرتبة. المدخلات بترتيبها الطبيعي؛ إن وُجدت طوابع زمنية
 * تُستخدم للحداثة، وإلا يُفترض أن آخر عنصر هو الأحدث.
 */
export function collectSuggestions(
  entries: Array<unknown | SuggestionEntry>,
  options: { query?: string; limit?: number; excludeExactQuery?: boolean } = {}
): string[] {
  const limit = options.limit ?? 50;
  const byKey = new Map<string, RankedCandidate>();

  entries.forEach((entry, index) => {
    const isEntry =
      entry !== null &&
      typeof entry === 'object' &&
      'value' in (entry as SuggestionEntry);
    const raw = isEntry ? (entry as SuggestionEntry).value : entry;
    const timestamp =
      isEntry && typeof (entry as SuggestionEntry).timestamp === 'number'
        ? ((entry as SuggestionEntry).timestamp as number)
        : 0;
    if (raw === null || raw === undefined) return;
    // صور مضمّنة (data URL) ليست قيماً قابلة للاقتراح
    const text = String(raw).trim().replace(/\s+/g, ' ');
    if (!text || text.startsWith('data:')) return;
    const key = normalizeSuggestionKey(text);
    if (!key) return;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
      if (index >= existing.lastIndex) {
        existing.lastIndex = index;
        existing.value = text; // أحدث صياغة/حالة أحرف
      }
      existing.lastTimestamp = Math.max(existing.lastTimestamp, timestamp);
    } else {
      byKey.set(key, { value: text, count: 1, lastIndex: index, lastTimestamp: timestamp });
    }
  });

  const queryKey = normalizeSuggestionKey(options.query || '');
  const candidates = Array.from(byKey.values()).filter((c) => {
    if (!queryKey) return true;
    const key = normalizeSuggestionKey(c.value);
    if (options.excludeExactQuery && key === queryKey) return false;
    return key.includes(queryKey);
  });

  const maxTimestamp = Math.max(0, ...candidates.map((c) => c.lastTimestamp));
  const maxIndex = Math.max(0, ...candidates.map((c) => c.lastIndex));

  candidates.sort((a, b) => {
    if (queryKey) {
      const aPrefix = normalizeSuggestionKey(a.value).startsWith(queryKey) ? 1 : 0;
      const bPrefix = normalizeSuggestionKey(b.value).startsWith(queryKey) ? 1 : 0;
      if (aPrefix !== bPrefix) return bPrefix - aPrefix;
    }
    // درجة مركبة: التكرار يغلب، والحداثة تكسر التعادل (نسبتها < 1 دائماً)
    const recency = (c: RankedCandidate) =>
      maxTimestamp > 0
        ? c.lastTimestamp / maxTimestamp
        : maxIndex > 0
          ? c.lastIndex / maxIndex
          : 0;
    const scoreDiff = b.count * 2 + recency(b) - (a.count * 2 + recency(a));
    if (scoreDiff !== 0) return scoreDiff;
    return a.value.localeCompare(b.value, 'ar');
  });

  return candidates.slice(0, limit).map((c) => c.value);
}

/** يرشّح قائمة اقتراحات جاهزة (مرتبة أصلاً) بما كتبه المستخدم، البادئة أولاً. */
export function filterRankedSuggestions(
  suggestions: string[],
  query: string,
  limit = 50
): string[] {
  const queryKey = normalizeSuggestionKey(query);
  if (!queryKey) return suggestions.slice(0, limit);
  const prefix: string[] = [];
  const contains: string[] = [];
  for (const s of suggestions) {
    const key = normalizeSuggestionKey(s);
    if (!key || key === queryKey) continue;
    if (key.startsWith(queryKey)) prefix.push(s);
    else if (key.includes(queryKey)) contains.push(s);
  }
  return [...prefix, ...contains].slice(0, limit);
}

/**
 * اقتراحات حقل من سجلات فعلية، مع حداثة من تاريخ السجل إن أمكن.
 * `getTimestamp` اختياري؛ بدونه يُستخدم ترتيب السجلات كما هو.
 */
export function collectRecordFieldSuggestions<T>(
  records: T[],
  getValue: (record: T) => unknown,
  options: {
    query?: string;
    limit?: number;
    getTimestamp?: (record: T) => number;
    /** قيم إضافية فعلية (مثل صفوف قالب/Excel) تُعامل كأقدم من السجلات. */
    extraValues?: unknown[];
  } = {}
): string[] {
  const entries: SuggestionEntry[] = [];
  for (const v of options.extraValues || []) entries.push({ value: v, timestamp: 0 });
  for (const rec of records || []) {
    entries.push({
      value: getValue(rec),
      timestamp: options.getTimestamp ? options.getTimestamp(rec) : undefined,
    });
  }
  return collectSuggestions(entries, options);
}

/** اقتراحات عمود في شبكة قيم (قالب كودي): نفس العمود عبر كل الصفوف. */
export function collectGridColumnSuggestions(
  values: Record<string, Record<string, string>>,
  columnId: string,
  rowOrder: string[],
  options: { query?: string; limit?: number } = {}
): string[] {
  return collectSuggestions(
    rowOrder.map((row) => values[row]?.[columnId]),
    options
  );
}

export interface FlowmeterMonthLike {
  [region: string]: { [date: string]: { before: number | null; after: number | null } };
}

/**
 * مناطق الفلوميتر: المناطق التي لها قراءات فعلية أولاً (بالتكرار/الحداثة)،
 * ثم بقية مناطق القالب بترتيبها الأصلي — لا منطقة مخترعة.
 */
export function collectFlowmeterRegionSuggestions(
  dataByMonth: Record<string, FlowmeterMonthLike>,
  templateRegions: string[],
  options: { query?: string; limit?: number } = {}
): string[] {
  const entries: SuggestionEntry[] = [];
  for (const monthKey of Object.keys(dataByMonth || {}).sort()) {
    const month = dataByMonth[monthKey] || {};
    for (const region of Object.keys(month)) {
      const days = Object.keys(month[region] || {}).sort();
      for (const day of days) {
        const entry = month[region][day];
        if (entry && (entry.before !== null || entry.after !== null)) {
          entries.push({ value: region, timestamp: Date.parse(day) || 0 });
        }
      }
    }
  }
  const used = collectSuggestions(entries, { limit: Number.MAX_SAFE_INTEGER });
  const usedKeys = new Set(used.map(normalizeSuggestionKey));
  const rest = templateRegions.filter((r) => !usedKeys.has(normalizeSuggestionKey(r)));
  const all = [...used, ...rest];
  return options.query
    ? filterRankedSuggestions(all, options.query, options.limit ?? 50)
    : all.slice(0, options.limit ?? 50);
}

/**
 * قراءات سابقة فعلية لمنطقة واحدة. لحقل «قبل» تُقترح أيضاً قيم «بعد» السابقة
 * (قراءة بعد الأمس هي مرشح طبيعي لقبل اليوم) — كلها أرقام مسجلة فعلاً.
 */
export function collectFlowmeterReadingSuggestions(
  dataByMonth: Record<string, FlowmeterMonthLike>,
  region: string,
  field: 'before' | 'after',
  options: { query?: string; limit?: number } = {}
): string[] {
  const target = normalizeSuggestionKey(region);
  if (!target) return [];
  const entries: SuggestionEntry[] = [];
  for (const monthKey of Object.keys(dataByMonth || {}).sort()) {
    const month = dataByMonth[monthKey] || {};
    for (const name of Object.keys(month)) {
      if (normalizeSuggestionKey(name) !== target) continue;
      for (const day of Object.keys(month[name] || {}).sort()) {
        const entry = month[name][day];
        if (!entry) continue;
        const ts = Date.parse(day) || 0;
        if (entry[field] !== null && entry[field] !== undefined) {
          entries.push({ value: String(entry[field]), timestamp: ts });
        }
        if (field === 'before' && entry.after !== null && entry.after !== undefined) {
          entries.push({ value: String(entry.after), timestamp: ts });
        }
      }
    }
  }
  return collectSuggestions(entries, { ...options, limit: options.limit ?? 12 });
}
