import type { GenericCustomerField, GenericMapping } from './customerInfoTemplate';

export type CustomerDataLanguage = 'ar' | 'en';

const EN_FIELD_LABELS: Record<GenericCustomerField, string> = {
  accountId: 'Account number', meterId: 'Meter number', customerName: 'Name', district: 'District',
  street: 'Street', branch: 'Branch', meterStatus: 'Meter status', waterSaStatus: 'Water status',
  sewerSaStatus: 'Sewer status', customerClass: 'Class', premiseType: 'Premise type',
  smartMeter: 'Smart meter', currentBalance: 'Balance', dueAmount: 'Amount due',
  dailyAverage: 'Daily average', lastMeterRead: 'Last reading', lastMeterReadDate: 'Reading date',
  nationalId: 'National ID', mobile: 'Mobile', birthDate: 'Date of birth',
  latitude: 'Latitude', longitude: 'Longitude',
};

export function customerFieldLabel(field: GenericCustomerField, arabicLabel: string, language: CustomerDataLanguage): string {
  return language === 'ar' ? arabicLabel : EN_FIELD_LABELS[field];
}

/** Localizes only known app-generated guards; district names and dates are user data. */
export function customerUploadGuardText(message: string, language: CustomerDataLanguage): string {
  if (language === 'ar') return message;
  let match = message.match(/^تنبيه: تاريخ تنفيذ الملف الجديد \((.+)\) أقدم من الحالي \((.+)\) — قد يكون ملفًا قديمًا\.$/);
  if (match) return `Warning: the new file's execution date (${match[1]}) is older than the current file (${match[2]}). This may be an outdated file.`;
  match = message.match(/^تنبيه: أغلب سجلات الملف الجديد من «(.+)» بينما الحالي من «(.+)» — قد يكون ملف منطقة أخرى\.$/);
  if (match) return `Warning: most records in the new file are from “${match[1]}”, while the current file is from “${match[2]}”. This may be a different area.`;
  match = message.match(/^تنبيه: عدد سجلات الملف الجديد \((\d+)\) أقل من نصف الحالي \((\d+)\)\.$/);
  if (match) return `Warning: the new file has ${match[1]} records, fewer than half the current ${match[2]}.`;
  return message;
}

/** Localizes app-generated meter reading anomalies while retaining dates and readings verbatim. */
export function customerReadingAnomalyText(message: string, language: CustomerDataLanguage): string {
  if (language === 'ar') return message;
  let match = message.match(/^قراءة راجعة في (.+): (.+) ← (.+)$/);
  if (match) return `Reading decreased on ${match[1]}: ${match[2]} → ${match[3]}`;
  match = message.match(/^استهلاك شاذ بين قراءتين: (.+) \(المعتاد ~(.+)\)$/);
  if (match) return `Unusual consumption between readings: ${match[1]} (usual ~${match[2]})`;
  return message;
}

export function customerFollowUpReasonText(reason: string, language: CustomerDataLanguage): string {
  if (language === 'ar') return reason;
  const labels: Record<string, string> = {
    'قراءة واقفة/قديمة': 'Reading stopped / outdated',
    'رقم عداد مكرر': 'Duplicate meter number',
    'عداد ذكي لا يرسل': 'Smart meter not reporting',
    'شكوى فاتورة عالية': 'High-bill complaint',
  };
  return labels[reason] ?? reason;
}

/** Header text from an imported workbook remains verbatim; only app-owned field labels are translated. */
export function customerMappingText(mapping: GenericMapping, arabicLabels: Record<GenericCustomerField, string>, language: CustomerDataLanguage): string {
  return (Object.entries(mapping.columns) as Array<[GenericCustomerField, number]>)
    .map(([field, index]) => {
      const sourceHeader = mapping.headers[index] || `عمود ${index + 1}`;
      const header = language === 'ar' ? sourceHeader : (mapping.headers[index] || `Column ${index + 1}`);
      const inferred = mapping.source[field] === 'values';
      const suffix = inferred ? (language === 'ar' ? ' (من شكل القيم)' : ' (inferred from values)') : '';
      return `${customerFieldLabel(field, arabicLabels[field], language)} ← «${header}»${suffix}`;
    })
    .join(' · ');
}

export interface CustomerImportPreviewSummary {
  total: number; matched: number; matchedByName: number; updated: number;
  filled: number; added: number; conflicts: number; skipped: number;
}
export function customerImportPreviewText(
  summary: CustomerImportPreviewSummary,
  ambiguousNames: Array<{ name: string; candidates: number }>,
  language: CustomerDataLanguage,
): string {
  const base = language === 'ar'
    ? `إجمالي ${summary.total} صفًا · مطابق للموجود ${summary.matched} (منها بالاسم ${summary.matchedByName}) · سيُحدَّث ${summary.updated} · سيُكمَّل نقص في ${summary.filled} · جديد سيُضاف ${summary.added} · تعارضات لن تُكتب فوق الموجود ${summary.conflicts} · بلا حساب/عداد سيُتخطى ${summary.skipped}`
    : `${summary.total} rows total · ${summary.matched} matched to existing records (${summary.matchedByName} by name) · ${summary.updated} to update · missing data to fill in ${summary.filled} · ${summary.added} new · ${summary.conflicts} conflicts (existing values will not be overwritten) · ${summary.skipped} without account/meter to skip`;
  if (!ambiguousNames.length) return base;
  const names = ambiguousNames.slice(0, 8).map(({ name, candidates }) => `${name} (${candidates})`).join(language === 'ar' ? '، ' : ', ');
  return `${base}${language === 'ar' ? ` · أسماء متشابهة لن تُطبق: ${names}` : ` · Similar names not applied: ${names}`}`;
}

/** Background OCR reasons are generated locally; never pass through provider diagnostics here. */
export function meterPhotoReasonText(message: string, language: CustomerDataLanguage): string {
  if (language === 'ar') return message;
  let match = message.match(/^اسم الملف يقترح الرقم (\d+) لكن لم يطابقه مصدر مستقل من الصورة — راجع الرقم\.(.*)$/);
  if (match) return `The filename suggests meter number ${match[1]}, but no independent image source confirmed it. Review the number.${translateOcrComparison(match[2])}`;
  match = message.match(/^مصادر رقم العداد مختلفة أو بها أكثر من احتمال — راجع الصورة واختر الرقم الصحيح\.(.*)$/);
  if (match) return `Meter-number sources disagree or have multiple candidates. Review the photo and choose the correct number.${translateOcrComparison(match[1])}`;
  match = message.match(/^رقم العداد من مصدر واحد فقط — أكّده من الصورة أو اكتبه يدويًا\.(.*)$/);
  if (match) return `The meter number came from a single source. Confirm it from the photo or enter it manually.${translateOcrComparison(match[1])}`;
  return message;
}

/** Localizes the app-owned aggregate report while retaining counts and meter identifiers. */
export function meterBulkReportText(message: string, language: CustomerDataLanguage): string {
  if (language === 'ar') return message;
  const pattern = /^معالجة (\d+) صورة: سُجّل في قائمة العدادات (\d+) \(باركود (\d+) · تعرّف الرقم من الصورة (\d+) · اسم ملف (\d+)\) · مكرر (\d+) · تحتاج تأكيدك\/توضيحك (\d+) · إحداثيات غير مقروءة (\d+) · صور لم يُقرأ رقمها (\d+)\. مقارنة OCR المحلي\/السحابي: اتفاق (\d+) · اختلاف\/غموض (\d+) · محلي فقط (\d+) · سحابي فقط (\d+) · بلا قراءة (\d+)\.(?: · (\d+) صورة مؤكدة من قبل سُجّلت فورًا دون سؤال)?(.*)$/;
  const match = message.match(pattern);
  if (!match) return message;
  const [, total, registered, barcode, photoRead, filename, duplicates, confirmation, gpsMissing, unreadablePhotos,
    agree, conflict, localOnly, cloudOnly, noReading, reused, trailing] = match;
  const duplicateWarnings = (trailing || '')
    .replace(/تنبيه: نفس الصورة مسجلة لعدادين مختلفين: (.+?) — راجعها\./g,
      (_warning, identifiers: string) => `Warning: the same photo is registered to different meter numbers: ${identifiers.split(' و ').join(' and ')} — review it.`)
    .replace('تنبيه: تعذر تشغيل محرك قراءة الأرقام المحلي؛ استمر التسجيل باستخدام المصادر المتاحة.', 'Notice: the local number-reading engine could not start; registration continued with available sources.')
    .replace('تنبيه: تعذر الوصول إلى خدمة التعرف على الصور؛ استمر التسجيل باستخدام المصادر المتاحة.', 'Notice: the image-recognition service was unavailable; registration continued with available sources.');
  return `Processed ${total} photo(s): ${registered} added to the meter list (barcode ${barcode} · photo number reading ${photoRead} · filename ${filename}) · ${duplicates} duplicates · ${confirmation} need confirmation · ${gpsMissing} coordinates unreadable · ${unreadablePhotos} photos without a readable number. Local/cloud OCR comparison: ${agree} agree · ${conflict} disagree/uncertain · ${localOnly} local only · ${cloudOnly} cloud only · ${noReading} unreadable${reused ? ` · ${reused} previously confirmed photo(s) registered without asking` : ''}${duplicateWarnings ? ` ${duplicateWarnings}` : ''}`;
}

function translateOcrComparison(detail: string): string {
  const match = detail.match(/^ مقارنة OCR — المحلي: (.+)؛ السحابي: (.+) \((.+)\)\.$/);
  if (!match) return '';
  const outcome: Record<string, string> = {
    اتفاق: 'agree', اختلاف: 'disagree', 'محلي غير حاسم': 'local inconclusive',
    'محلي فقط': 'local only', 'سحابي فقط': 'cloud only', 'بلا قراءة': 'no reading',
  };
  const value = (candidate: string) => candidate === 'لا قراءة' ? 'no reading' : candidate;
  return ` OCR comparison — local: ${value(match[1])}; cloud: ${value(match[2])} (${outcome[match[3]] ?? 'status unavailable'}).`;
}
