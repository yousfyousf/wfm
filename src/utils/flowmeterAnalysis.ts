import {
  FLOWMETER_MONTHLY_REGIONS,
  computeRegionIndicators,
  flowmeterQuantity,
  type FlowmeterMonthData,
  type FlowmeterRegion,
} from './flowmeterMonthlyTemplate';

/** قفزة شاذة: كمية يوم تتجاوز 2.5 ضعف متوسط المنطقة اليومي (بحد أدنى 4 أيام معبأة). */
export const FLOWMETER_SPIKE_FACTOR = 2.5;
export const FLOWMETER_SPIKE_MIN_DAYS = 4;

export interface FlowmeterDailyTotal {
  date: string;
  day: number;
  total: number;
  filledRegions: number;
}

export interface FlowmeterRegionRank {
  name: string;
  total: number;
  sharePercent: number;
  filledDays: number;
  completionPercent: number;
  negativeDays: number;
  previousTotal: number | null;
  changePercent: number | null;
}

export interface FlowmeterAnomaly {
  region: string;
  date: string;
  quantity: number;
  regionDailyAverage: number;
  kind: 'negative' | 'spike';
}

export interface FlowmeterAnalysis {
  total: number;
  /** المتوسط اليومي = الإجمالي ÷ عدد الأيام التي فيها قراءة واحدة على الأقل. */
  dailyAverage: number;
  filledDaysCount: number;
  /** قراءات كاملة (قبل وبعد معاً) — وحدها تدخل حساب الكمية. */
  readingsCount: number;
  /** قراءات ناقصة (قبل فقط أو بعد فقط) — بلا كمية حتى تُكمل. */
  partialReadingsCount: number;
  completionPercent: number;
  filledRegions: number;
  regionsCount: number;
  /** Regions that can actually be filled (meter !== 'none'). */
  eligibleRegionsCount: number;
  topRegion: FlowmeterRegionRank | null;
  lowestRegion: FlowmeterRegionRank | null;
  peakDay: FlowmeterDailyTotal | null;
  lowDay: FlowmeterDailyTotal | null;
  dailyTotals: FlowmeterDailyTotal[];
  ranking: FlowmeterRegionRank[];
  unfilledRegions: string[];
  negatives: FlowmeterAnomaly[];
  spikes: FlowmeterAnomaly[];
  previous: {
    hasData: boolean;
    total: number;
    changePercent: number | null;
  };
}

function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function previousMonthKey(year: number, month: number): { year: number; month: number; key: string } {
  const y = month === 1 ? year - 1 : year;
  const m = month === 1 ? 12 : month - 1;
  return { year: y, month: m, key: `${y}-${String(m).padStart(2, '0')}` };
}

export function hasFlowmeterData(data: FlowmeterMonthData | undefined): boolean {
  if (!data) return false;
  return Object.values(data).some((byDate) =>
    Object.values(byDate || {}).some((e) => e && (e.before !== null || e.after !== null))
  );
}

export function computeFlowmeterAnalysis(params: {
  data: FlowmeterMonthData;
  dates: string[];
  regions?: readonly FlowmeterRegion[];
  previousData?: FlowmeterMonthData;
  previousDates?: string[];
}): FlowmeterAnalysis {
  const regions = params.regions ?? FLOWMETER_MONTHLY_REGIONS;
  const { data, dates } = params;
  const hasPrevious = hasFlowmeterData(params.previousData);

  const dailyTotals: FlowmeterDailyTotal[] = dates.map((date) => {
    let total = 0;
    let filledRegions = 0;
    for (const region of regions) {
      const qty = flowmeterQuantity(data[region.name]?.[date]);
      if (qty !== null) {
        total += qty;
        filledRegions += 1;
      }
    }
    return { date, day: Number(date.slice(8, 10)), total: round2(total), filledRegions };
  });

  const negatives: FlowmeterAnomaly[] = [];
  const spikes: FlowmeterAnomaly[] = [];
  let readingsCount = 0;
  let partialReadingsCount = 0;
  let filledCells = 0;
  for (const region of regions) {
    for (const date of dates) {
      const entry = data[region.name]?.[date];
      if (entry && (entry.before === null) !== (entry.after === null)) {
        partialReadingsCount += 1;
      }
    }
  }

  const eligibleRegions = regions.filter((region) => region.meter !== 'none');
  const rawRanking = regions.map((region) => {
    const ind = computeRegionIndicators(data[region.name], dates);
    // Completion denominator/numerator exclude meter:'none' regions —
    // they have no flowmeter to fill.
    if (region.meter !== 'none') filledCells += ind.filledDays;
    readingsCount += ind.filledDays;
    const prevInd = hasPrevious && params.previousDates
      ? computeRegionIndicators(params.previousData?.[region.name], params.previousDates)
      : null;
    for (const date of dates) {
      const qty = flowmeterQuantity(data[region.name]?.[date]);
      if (qty === null) continue;
      if (qty < 0) {
        negatives.push({ region: region.name, date, quantity: qty, regionDailyAverage: round2(ind.dailyAverage), kind: 'negative' });
      } else if (
        ind.filledDays >= FLOWMETER_SPIKE_MIN_DAYS &&
        ind.dailyAverage > 0 &&
        qty > ind.dailyAverage * FLOWMETER_SPIKE_FACTOR
      ) {
        spikes.push({ region: region.name, date, quantity: qty, regionDailyAverage: round2(ind.dailyAverage), kind: 'spike' });
      }
    }
    return {
      name: region.name,
      total: round2(ind.total),
      filledDays: ind.filledDays,
      completionPercent: ind.completionPercent,
      negativeDays: ind.negativeDays,
      previousTotal: prevInd ? round2(prevInd.total) : null,
    };
  });

  const total = round2(rawRanking.reduce((sum, r) => sum + r.total, 0));
  // Shares are of the positive total: a negative region must not push
  // another region's share above 100%.
  const positiveTotal = rawRanking.reduce((sum, r) => sum + Math.max(0, r.total), 0);
  const ranking: FlowmeterRegionRank[] = rawRanking
    .map((r) => ({
      ...r,
      sharePercent:
        positiveTotal > 0
          ? Math.max(-100, Math.min(100, round2((r.total / positiveTotal) * 100)))
          : 0,
      changePercent: r.previousTotal === null ? null : percentChange(r.total, r.previousTotal),
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ar'));

  const filledRanking = ranking.filter((r) => r.filledDays > 0);
  const filledDaily = dailyTotals.filter((d) => d.filledRegions > 0);
  const previousTotal = hasPrevious
    ? round2(ranking.reduce((sum, r) => sum + (r.previousTotal ?? 0), 0))
    : 0;

  return {
    total,
    dailyAverage: filledDaily.length > 0 ? round2(total / filledDaily.length) : 0,
    filledDaysCount: filledDaily.length,
    readingsCount,
    partialReadingsCount,
    completionPercent:
      eligibleRegions.length > 0 && dates.length > 0
        ? Math.min(100, Math.round((filledCells / (eligibleRegions.length * dates.length)) * 1000) / 10)
        : 0,
    filledRegions: filledRanking.length,
    regionsCount: regions.length,
    eligibleRegionsCount: eligibleRegions.length,
    topRegion: filledRanking[0] ?? null,
    lowestRegion: filledRanking.length > 0 ? filledRanking[filledRanking.length - 1] : null,
    peakDay: filledDaily.length > 0
      ? filledDaily.reduce((best, d) => (d.total > best.total ? d : best), filledDaily[0])
      : null,
    lowDay: filledDaily.length > 0
      ? filledDaily.reduce((best, d) => (d.total < best.total ? d : best), filledDaily[0])
      : null,
    dailyTotals,
    ranking,
    unfilledRegions: ranking.filter((r) => r.filledDays === 0).map((r) => r.name),
    negatives: negatives.sort((a, b) => a.date.localeCompare(b.date)),
    spikes: spikes.sort((a, b) => b.quantity - a.quantity),
    previous: {
      hasData: hasPrevious,
      total: previousTotal,
      changePercent: hasPrevious ? percentChange(total, previousTotal) : null,
    },
  };
}

function fmt(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** تحليل نصي وتنبيهات تلقائية بصياغة عربية مختصرة. */
export function buildFlowmeterInsights(analysis: FlowmeterAnalysis, language: 'ar' | 'en' = 'ar'): string[] {
  const ar = language === 'ar';
  const insights: string[] = [];
  if (analysis.readingsCount === 0) {
    return [analysis.partialReadingsCount > 0
      ? ar
        ? `لا توجد قراءات كاملة في هذا الشهر بعد؛ توجد ${analysis.partialReadingsCount} قراءة ناقصة (قبل فقط أو بعد فقط) بلا كمية حتى تُكملها.`
        : `There are no complete readings this month yet; ${analysis.partialReadingsCount} partial reading(s) (Before or After only) have no quantity until completed.`
      : ar
        ? 'لا توجد قراءات مسجلة في هذا الشهر بعد؛ سجّل أول قراءة لتظهر المؤشرات والتحليل هنا.'
        : 'No readings are saved for this month yet. Add the first reading to see indicators and analysis here.'];
  }
  if (analysis.topRegion) {
    insights.push(ar
      ? `أعلى منطقة: «${analysis.topRegion.name}» بإجمالي ${fmt(analysis.topRegion.total)} (${fmt(analysis.topRegion.sharePercent)}% من إجمالي الشهر).`
      : `Top location: “${analysis.topRegion.name}” with ${fmt(analysis.topRegion.total)} (${fmt(analysis.topRegion.sharePercent)}% of the monthly total).`);
  }
  if (analysis.lowestRegion && analysis.lowestRegion.name !== analysis.topRegion?.name) {
    insights.push(ar
      ? `أقل منطقة معبأة: «${analysis.lowestRegion.name}» بإجمالي ${fmt(analysis.lowestRegion.total)} (${fmt(analysis.lowestRegion.sharePercent)}% من الإجمالي).`
      : `Lowest filled location: “${analysis.lowestRegion.name}” with ${fmt(analysis.lowestRegion.total)} (${fmt(analysis.lowestRegion.sharePercent)}% of the total).`);
  }
  if (analysis.peakDay) {
    insights.push(ar
      ? `يوم الذروة: ${analysis.peakDay.date} بإجمالي يومي ${fmt(analysis.peakDay.total)} من ${analysis.peakDay.filledRegions} منطقة.`
      : `Peak day: ${analysis.peakDay.date}, daily total ${fmt(analysis.peakDay.total)} across ${analysis.peakDay.filledRegions} location(s).`);
  }
  if (analysis.lowDay && analysis.lowDay.date !== analysis.peakDay?.date) {
    insights.push(ar
      ? `أقل يوم معبأ: ${analysis.lowDay.date} بإجمالي يومي ${fmt(analysis.lowDay.total)}.`
      : `Lowest filled day: ${analysis.lowDay.date}, daily total ${fmt(analysis.lowDay.total)}.`);
  }
  insights.push(ar
    ? `اكتمال التعبئة ${analysis.completionPercent}% — عُبّئت ${analysis.filledRegions} من ${analysis.regionsCount} منطقة، و${analysis.readingsCount} قراءة كاملة${analysis.partialReadingsCount > 0 ? ` و${analysis.partialReadingsCount} ناقصة بلا كمية` : ''} في ${analysis.filledDaysCount} يوم.`
    : `Entry completion ${analysis.completionPercent}% — ${analysis.filledRegions} of ${analysis.regionsCount} locations have entries, with ${analysis.readingsCount} complete reading(s)${analysis.partialReadingsCount > 0 ? ` and ${analysis.partialReadingsCount} partial reading(s) without quantity` : ''} across ${analysis.filledDaysCount} day(s).`);
  if (analysis.unfilledRegions.length > 0) {
    const names = analysis.unfilledRegions.slice(0, 6).join(ar ? '، ' : ', ');
    insights.push(ar
      ? `مناطق لم تُعبأ بعد (${analysis.unfilledRegions.length}): ${names}${analysis.unfilledRegions.length > 6 ? '…' : ''}.`
      : `Locations with no entries yet (${analysis.unfilledRegions.length}): ${names}${analysis.unfilledRegions.length > 6 ? '…' : ''}.`);
  }
  if (analysis.negatives.length > 0) {
    const sample = analysis.negatives.slice(0, 3)
      .map((n) => `${ar ? `«${n.region}»` : `“${n.region}”`} ${n.date} (${fmt(n.quantity)})`)
      .join(ar ? '، ' : ', ');
    insights.push(ar
      ? `قراءات سالبة (بعد أقل من قبل) عددها ${analysis.negatives.length}: ${sample}${analysis.negatives.length > 3 ? '…' : ''} — راجعها فقد تكون خطأ إدخال أو استبدال عداد.`
      : `Negative readings (After is below Before): ${analysis.negatives.length}: ${sample}${analysis.negatives.length > 3 ? '…' : ''} — review for entry errors or a meter replacement.`);
  }
  if (analysis.spikes.length > 0) {
    const sample = analysis.spikes.slice(0, 3)
      .map((s) => `${ar ? `«${s.region}»` : `“${s.region}”`} ${s.date}: ${fmt(s.quantity)} ${ar ? `مقابل متوسط يومي ${fmt(s.regionDailyAverage)}` : `vs. daily average ${fmt(s.regionDailyAverage)}`}`)
      .join(ar ? '، ' : ', ');
    insights.push(ar
      ? `قفزات شاذة مقارنة بمتوسط المنطقة عددها ${analysis.spikes.length}: ${sample}${analysis.spikes.length > 3 ? '…' : ''}.`
      : `Unusual spikes compared with the location average (${analysis.spikes.length}): ${sample}${analysis.spikes.length > 3 ? '…' : ''}.`);
  }
  if (analysis.previous.hasData) {
    if (analysis.previous.changePercent !== null) {
      const direction = analysis.previous.changePercent > 0
        ? (ar ? 'ارتفع' : 'increased')
        : analysis.previous.changePercent < 0 ? (ar ? 'انخفض' : 'decreased') : (ar ? 'ثبت' : 'was unchanged');
      insights.push(ar
        ? `مقارنة بالشهر السابق: ${direction} الإجمالي بنسبة ${fmt(Math.abs(analysis.previous.changePercent))}% (من ${fmt(analysis.previous.total)} إلى ${fmt(analysis.total)}).`
        : `Compared with the previous month, the total ${direction} by ${fmt(Math.abs(analysis.previous.changePercent))}% (from ${fmt(analysis.previous.total)} to ${fmt(analysis.total)}).`);
    } else {
      insights.push(ar
        ? `إجمالي الشهر السابق ${fmt(analysis.previous.total)}؛ لا يمكن حساب نسبة التغير لأن أساس المقارنة صفر.`
        : `Previous-month total: ${fmt(analysis.previous.total)}; percentage change cannot be calculated because the comparison baseline is zero.`);
    }
  } else {
    insights.push(ar
      ? 'لا توجد بيانات للشهر السابق محلياً، لذا لا تظهر مقارنة شهرية بعد.'
      : 'No previous-month data is stored locally, so a month-over-month comparison is not available.');
  }
  return insights;
}
