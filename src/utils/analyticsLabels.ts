/**
 * Analytics naming follows the selected template (Youssef 2026-12-18):
 * opening «بحث العدادات» said «إجمالي البلاغات 51» when it must say
 * «51 عداد». Every card/chart/export label derives from these nouns.
 */
export interface AnalyticsNouns {
  /** عداد / عميل / بلاغ / قراءة / سجل */
  singularAr: string;
  /** العدادات / العملاء / البلاغات / القراءات / السجلات */
  pluralAr: string;
  singularEn: string;
  pluralEn: string;
  /** Grouping dimension: مصدر الرقم / الفرع / المقاول / الموقع */
  entityAr: string;
  entityEn: string;
  /** Category dimension: حالة المطابقة / حالة المياه / نوع البلاغ */
  categoryAr: string;
  categoryEn: string;
}

export function analyticsNounsForTemplate(
  kind: string | undefined,
  name: string | undefined,
  isFlowmeterMode?: boolean,
): AnalyticsNouns {
  const n = name || '';
  if (kind === 'meter_search' || n.includes('بحث العدادات')) {
    return {
      singularAr: 'عداد', pluralAr: 'العدادات', singularEn: 'meter', pluralEn: 'Meters',
      entityAr: 'مصدر الرقم', entityEn: 'Number source',
      categoryAr: 'حالة المطابقة', categoryEn: 'Match status',
    };
  }
  if (kind === 'customer_info' || n.includes('بيانات العملاء')) {
    return {
      singularAr: 'عميل', pluralAr: 'العملاء', singularEn: 'customer', pluralEn: 'Customers',
      entityAr: 'الفرع / الحي', entityEn: 'Branch / district',
      categoryAr: 'حالة المياه', categoryEn: 'Water status',
    };
  }
  if (kind === 'flowmeter_monthly' || isFlowmeterMode || n.includes('كميات') || n.includes('فلوميتر')) {
    return {
      singularAr: 'قراءة', pluralAr: 'القراءات', singularEn: 'reading', pluralEn: 'Readings',
      entityAr: 'الموقع', entityEn: 'Location',
      categoryAr: 'التصنيف', categoryEn: 'Category',
    };
  }
  if (kind === 'code' || (kind && kind !== 'reports')) {
    return {
      singularAr: 'سجل', pluralAr: 'السجلات', singularEn: 'record', pluralEn: 'Records',
      entityAr: 'الجهة / المسؤول', entityEn: 'Entity / owner',
      categoryAr: 'التصنيف / النوع', categoryEn: 'Category',
    };
  }
  return {
    singularAr: 'بلاغ', pluralAr: 'البلاغات', singularEn: 'report', pluralEn: 'Reports',
    entityAr: 'المقاول', entityEn: 'Contractor',
    categoryAr: 'نوع البلاغ', categoryEn: 'Report type',
  };
}
