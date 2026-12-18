export type AnalyticsPanelId =
  | 'contractor_inspector'
  | 'by_type'
  | 'by_contractor'
  | 'yearly_sla';

export interface AnalyticsPanelConfigItem {
  id: AnalyticsPanelId;
  visible: boolean;
  order: number;
}

export const ANALYTICS_LAYOUT_STORAGE_KEY = 'balaghat_analytics_layout_v2';

export const DEFAULT_ANALYTICS_PANELS: AnalyticsPanelConfigItem[] = [
  { id: 'contractor_inspector', visible: true, order: 0 },
  { id: 'by_type', visible: true, order: 1 },
  { id: 'by_contractor', visible: true, order: 2 },
  { id: 'yearly_sla', visible: true, order: 3 },
];

export const ANALYTICS_PANEL_LABELS: Record<
  AnalyticsPanelId,
  { ar: string; en: string }
> = {
  contractor_inspector: {
    ar: 'ملخص أداء الجهة / المقاول المحدد',
    en: 'Selected Entity / Contractor Inspector',
  },
  by_type: {
    ar: 'التوزيع حسب التصنيف / النوع (دائري + عمودي)',
    en: 'Distribution by Category / Type (Pie + Bar)',
  },
  by_contractor: {
    ar: 'المقارنة حسب المقاول / المحطة (دائري + عمودي)',
    en: 'Comparison by Entity / Contractor (Pie + Bar)',
  },
  yearly_sla: {
    ar: 'المقارنة السنوية للأداء والالتزام',
    en: 'Annual SLA & Completion Comparison',
  },
};


/** Panel labels adapted to the selected template's nouns/columns. */
export function analyticsPanelLabelsFor(
  nouns?: import('./analyticsLabels').AnalyticsNouns,
): Record<AnalyticsPanelId, { ar: string; en: string }> {
  if (!nouns) return ANALYTICS_PANEL_LABELS;
  return {
    contractor_inspector: {
      ar: `ملخص ${nouns.entityAr} المحدد`,
      en: `Selected ${nouns.entityEn} summary`,
    },
    by_type: {
      ar: `توزيع ${nouns.pluralAr} حسب ${nouns.categoryAr} (دائري + عمودي)`,
      en: `${nouns.pluralEn} by ${nouns.categoryEn} (Pie + Bar)`,
    },
    by_contractor: {
      ar: `توزيع ${nouns.pluralAr} حسب ${nouns.entityAr} (دائري + عمودي)`,
      en: `${nouns.pluralEn} by ${nouns.entityEn} (Pie + Bar)`,
    },
    yearly_sla: {
      ar: `المقارنة السنوية لـ${nouns.pluralAr}`,
      en: `Annual ${nouns.pluralEn} comparison`,
    },
  };
}

export function normalizeAnalyticsPanels(
  raw?: Array<{ id?: string; visible?: boolean; order?: number }> | null
): AnalyticsPanelConfigItem[] {
  const defaultOrder = DEFAULT_ANALYTICS_PANELS.map((p) => p.id);
  const byId = new Map<AnalyticsPanelId, AnalyticsPanelConfigItem>();
  for (const def of DEFAULT_ANALYTICS_PANELS) {
    byId.set(def.id, { ...def });
  }

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item.id !== 'string') continue;
      if (!defaultOrder.includes(item.id as AnalyticsPanelId)) continue;
      const id = item.id as AnalyticsPanelId;
      byId.set(id, {
        id,
        visible: typeof item.visible === 'boolean' ? item.visible : true,
        order:
          typeof item.order === 'number' && Number.isFinite(item.order)
            ? item.order
            : byId.get(id)!.order,
      });
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => a.order - b.order)
    .map((p, idx) => ({ ...p, order: idx }));
}

export function loadAnalyticsPanelsConfig(): AnalyticsPanelConfigItem[] {
  if (typeof window === 'undefined') return [...DEFAULT_ANALYTICS_PANELS];
  try {
    const raw = window.localStorage.getItem(ANALYTICS_LAYOUT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return normalizeAnalyticsPanels(parsed);
      }
    }
  } catch {
    // ignore
  }
  return [...DEFAULT_ANALYTICS_PANELS];
}

export function saveAnalyticsPanelsConfig(
  panels: AnalyticsPanelConfigItem[]
): AnalyticsPanelConfigItem[] {
  const normalized = normalizeAnalyticsPanels(panels);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        ANALYTICS_LAYOUT_STORAGE_KEY,
        JSON.stringify(normalized)
      );
    } catch {
      // ignore
    }
  }
  return normalized;
}

export function resetAnalyticsPanelsConfig(): AnalyticsPanelConfigItem[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(ANALYTICS_LAYOUT_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return [...DEFAULT_ANALYTICS_PANELS];
}

export function moveAnalyticsPanel(
  panels: AnalyticsPanelConfigItem[],
  id: AnalyticsPanelId,
  direction: 'up' | 'down'
): AnalyticsPanelConfigItem[] {
  const sorted = [...panels].sort((a, b) => a.order - b.order);
  const idx = sorted.findIndex((p) => p.id === id);
  if (idx === -1) return sorted;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= sorted.length) return sorted;
  const temp = sorted[idx];
  sorted[idx] = sorted[swapIdx];
  sorted[swapIdx] = temp;
  return sorted.map((p, order) => ({ ...p, order }));
}
