import type { LucideIcon } from 'lucide-react';
import {
  calculateAssignmentMinutes,
  classifyReportDelay,
  clampDelayForAverage,
  complianceRate,
  type ReportRecord,
} from './reportLogic';

/**
 * سياق المؤشرات (KPIs) والتسميات لكل قالب على حدة — «كل قالب على روحه»:
 * - «لوحة البلاغات» (المسار الافتراضي عند التشغيل) تحتفظ بمؤشرات البلاغات الخاصة بها.
 * - قوالب الضخ (الغزالة / كميات الضخ اليومية) تحصل على مؤشرات القالب نفسه:
 *   إجمالي الكمية الموزعة/المستهلكة، عدد المواقع المسجلة، تنبيهات القراءات،
 *   وأيام الترحيل التلقائي — دون أي مسمى أو منطق مستعار من «لوحة البلاغات».
 */
export type KpiStyleSlot = 'total' | 'onTime' | 'delayed' | 'compliance';

export type KpiIconId = 'file' | 'check' | 'alert' | 'droplets' | 'map' | 'repeat' | 'shield';

/** خريطة أيقونات المؤشرات (للمكوّنات العرضية) */
export type KpiCardIconMap = Record<KpiIconId, LucideIcon>;

export interface TemplateKpiCardDef {
  key: string;
  styleSlot: KpiStyleSlot;
  icon: KpiIconId;
  labelAr: string;
  labelEn: string;
  value: number | string;
  valueSuffix?: string;
  hintAr: string;
  hintEn: string;
}

export type TemplateKpiSource = 'complaints' | 'pumping' | 'daily_pumping';

export interface TemplateKpiContext {
  source: TemplateKpiSource;
  titleAr: string;
  titleEn: string;
  cards: TemplateKpiCardDef[];
}

export function buildComplaintsKpiCards(
  reports: ReportRecord[],
  maxDelayThreshold: number
): TemplateKpiCardDef[] {
  const threshold = Number.isFinite(maxDelayThreshold) && maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  let onTime = 0;
  let delayed = 0;
  let delaySum = 0;
  let delayCount = 0;

  for (const r of reports) {
    const mins =
      typeof r.assignmentDelayMinutes === 'number' && Number.isFinite(r.assignmentDelayMinutes)
        ? r.assignmentDelayMinutes
        : calculateAssignmentMinutes(
            r.operationDate,
            r.operationStartTime,
            r.assignmentDate,
            r.assignmentTime
          );
    if (typeof mins === 'number' && Number.isFinite(mins)) {
      delaySum += clampDelayForAverage(mins);
      delayCount += 1;
    }
    const cls = classifyReportDelay(
      { ...r, assignmentDelayMinutes: typeof mins === 'number' && Number.isFinite(mins) ? mins : 0 },
      threshold
    );
    if (cls === 'delayed') delayed += 1;
    else if (cls === 'onTime') onTime += 1;
    // Undated/uncomputable: neither on time nor delayed.
  }

  const total = reports.length;
  const compliancePct = complianceRate(onTime, total);

  return [
    {
      key: 'total_records',
      styleSlot: 'total',
      icon: 'file',
      labelAr: 'إجمالي السجلات',
      labelEn: 'Total Records',
      value: total,
      hintAr: 'ضمن النطاق المصفى حالياً',
      hintEn: 'Within active filter scope',
    },
    {
      key: 'on_time',
      styleSlot: 'onTime',
      icon: 'check',
      labelAr: 'ضمن المدة النظامية',
      labelEn: 'On Time',
      value: onTime,
      hintAr: `≤ ${threshold} دقيقة`,
      hintEn: `<= ${threshold} min threshold`,
    },
    {
      key: 'delayed',
      styleSlot: 'delayed',
      icon: 'alert',
      labelAr: 'تجاوز حد التأخير',
      labelEn: 'Exceeded Limit',
      value: delayed,
      hintAr: 'متوسط التأخير (دقيقة)',
      hintEn: 'Avg delay (min)',
    },
    {
      key: 'compliance',
      styleSlot: 'compliance',
      icon: 'shield',
      labelAr: 'نسبة الالتزام بالوقت',
      labelEn: 'SLA Compliance',
      value: compliancePct === null ? '—' : compliancePct,
      valueSuffix: compliancePct === null ? undefined : '%',
      hintAr: 'مؤشر الأداء الفوري',
      hintEn: 'Live response accuracy',
    },
  ];
}

export interface PumpingKpiInputs {
  totalQuantity: number;
  locationsCount: number;
  negativeWarningsCount: number;
  carriedForwardCount: number;
}

/**
 * مؤشرات قوالب الضخ الخاصة بها:
 * - إجمالي الكمية الموزعة/المستهلكة (TOTAL)
 * - عدد المواقع المسجلة
 * - تنبيهات القراءات (بعد < قبل)
 * - أيام الترحيل التلقائي
 */
export function buildPumpingKpiCards(
  source: 'pumping' | 'daily_pumping',
  inputs: PumpingKpiInputs
): TemplateKpiCardDef[] {
  const isDaily = source === 'daily_pumping';
  const totalLabelAr = isDaily ? 'إجمالي كميات الضخ' : 'إجمالي الكمية الموزعة';
  const totalLabelEn = isDaily ? 'Total Pumped Quantity' : 'Total Distributed Quantity';
  const totalHintAr = isDaily ? 'مجموع الكميات اليومية (بعد − قبل)' : 'مجموع الفروقات اليومية فقط';
  const totalHintEn = isDaily ? 'Sum of daily deltas (after − before)' : 'Sum of daily recorded deltas';
  const negativeLabelAr = isDaily ? 'تنبيهات (بعد < قبل)' : 'تنبيهات نقص القراءة';
  const negativeLabelEn = isDaily ? 'Negative-delta alerts (after < before)' : 'Reading-drop alerts';
  const negativeHintAr = isDaily ? 'أيام القراءات العكسية تحتاج مراجعة' : 'قراءات متناقصة بحاجة مراجعة';
  const negativeHintEn = isDaily ? 'Days with reversed readings need review' : 'Reversed readings need review';

  return [
    {
      key: 'total_quantity',
      styleSlot: 'total',
      icon: 'droplets',
      labelAr: totalLabelAr,
      labelEn: totalLabelEn,
      value: Math.round((inputs.totalQuantity || 0) * 1000) / 1000,
      valueSuffix: isDaily ? 'm³' : undefined,
      hintAr: totalHintAr,
      hintEn: totalHintEn,
    },
    {
      key: 'locations_count',
      styleSlot: 'onTime',
      icon: 'map',
      labelAr: 'عدد المواقع المسجلة',
      labelEn: 'Registered Locations',
      value: inputs.locationsCount || 0,
      hintAr: 'محطات/مواقع القراءات في جدول القالب',
      hintEn: 'Sites in the template grid',
    },
    {
      key: 'negative_alerts',
      styleSlot: 'delayed',
      icon: 'alert',
      labelAr: negativeLabelAr,
      labelEn: negativeLabelEn,
      value: inputs.negativeWarningsCount || 0,
      hintAr: negativeHintAr,
      hintEn: negativeHintEn,
    },
    {
      key: 'carry_forward_days',
      styleSlot: 'compliance',
      icon: 'repeat',
      labelAr: 'أيام الترحيل التلقائي',
      labelEn: 'Carry-Forward Days',
      value: inputs.carriedForwardCount || 0,
      hintAr: 'أيام غير مسجلة رُحّلت فيها آخر قراءة (الكمية = 0)',
      hintEn: 'Unrecorded days where the last reading was carried (qty = 0)',
    },
  ];
}

export function resolveTemplateKpiContext(
  source: TemplateKpiSource,
  inputs: {
    complaints?: { reports: ReportRecord[]; maxDelayThreshold: number };
    pumping?: PumpingKpiInputs;
  }
): TemplateKpiContext {
  if (source === 'complaints') {
    const reports = inputs.complaints?.reports ?? [];
    return {
      source,
      titleAr: 'لوحة البلاغات',
      titleEn: 'Reports Board',
      cards: buildComplaintsKpiCards(reports, inputs.complaints?.maxDelayThreshold ?? 15),
    };
  }
  const p = inputs.pumping ?? {
    totalQuantity: 0,
    locationsCount: 0,
    negativeWarningsCount: 0,
    carriedForwardCount: 0,
  };
  return {
    source,
    titleAr: source === 'daily_pumping' ? 'كميات الضخ اليومية' : 'كمية المياه الموزعة',
    titleEn: source === 'daily_pumping' ? 'Daily Pumping Quantities' : 'Distributed Water Quantity',
    cards: buildPumpingKpiCards(source, p),
  };
}

const COMPLAINTS_BANNED_LABELS = [
  'البلاغ',
  'تجاوز حد التأخير',
  'نسبة الالتزام بالوقت',
  'المدة النظامية',
  'SLA Compliance',
];

/**
 * حارس الفصل: تسميات/مؤشرات صفحة القالب (غير البلاغات) لا يجب أن تحتوي أي
 * مسمى أو منطق خاص بـ«لوحة البلاغات».
 */
export function assertNoComplaintsLabelLeakage(cards: TemplateKpiCardDef[]): boolean {
  return cards.every((card) => {
    const text = `${card.labelAr} ${card.labelEn} ${card.hintAr} ${card.hintEn}`;
    return COMPLAINTS_BANNED_LABELS.every((banned) => !text.includes(banned));
  });
}

export function assertPumpingContextIsolated(
  source: TemplateKpiSource,
  cards: TemplateKpiCardDef[]
): boolean {
  if (source === 'complaints') return true; // «لوحة البلاغات» تحفظ مؤشراتها الخاصة
  return assertNoComplaintsLabelLeakage(cards);
}
