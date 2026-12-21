import type { SupportedLanguage } from './i18n';
import type { ExcelImportIssue, ImportIssueField } from './excelImport';

const ISSUE_LABELS: Record<ImportIssueField, string> = {
  contractor: 'Contractor',
  reportType: 'Report type',
  location: 'Location',
  workOrder: 'Work order',
  operationDate: 'Operation date',
  operationStartTime: 'Operation start time',
  whatsappReceivedTime: 'WhatsApp received time',
  assignmentDate: 'Assignment date',
  assignmentTime: 'Assignment time',
  assignmentIssue: 'Assignment delay reason',
  duplicate: 'Duplicate CCB / work order',
};

export function localizeExcelImportIssue(
  issue: ExcelImportIssue,
  language: SupportedLanguage,
): ExcelImportIssue {
  if (language !== 'en') return issue;
  const label = issue.field === 'assignmentIssue'
    ? `Delay reason over ${issue.label.match(/\d+/)?.[0] || ''} minutes`
    : ISSUE_LABELS[issue.field];
  const { field, rawValue, reason } = issue;
  let localizedReason = reason;
  switch (field) {
    case 'contractor': localizedReason = 'Contractor name is missing in this row.'; break;
    case 'reportType': localizedReason = 'Report type is not specified in this row.'; break;
    case 'location': localizedReason = 'Location is not specified in this row.'; break;
    case 'operationDate':
      localizedReason = rawValue
        ? `Unrecognized date format "${rawValue}" (expected DD-MM-YYYY).`
        : 'Operation date is empty.';
      break;
    case 'workOrder': {
      if (reason.startsWith('رقم أمر العمل فارغ')) {
        localizedReason = 'Work-order number is empty (14 digits required).';
      } else if (reason.includes('لا تحتوي على أرقام صالحة')) {
        localizedReason = `Value "${rawValue}" contains no valid digits (14 required).`;
      } else {
        const length = /يتكون من (\d+) خانة/.exec(reason)?.[1];
        if (length) localizedReason = `Work-order number has ${length} digits; 14 are required.`;
        else if (reason.includes('رموز أو مسافات زائدة')) localizedReason = 'Work-order number contains extra symbols or spaces.';
      }
      break;
    }
    case 'operationStartTime':
      localizedReason = rawValue
        ? `Invalid time format "${rawValue}" (expected HH:MM).`
        : 'Operation start time is empty.';
      break;
    case 'whatsappReceivedTime': localizedReason = `Invalid WhatsApp time format "${rawValue}" (expected HH:MM).`; break;
    case 'assignmentDate':
      localizedReason = rawValue
        ? `Unrecognized assignment date format "${rawValue}".`
        : 'Assignment date is empty.';
      break;
    case 'assignmentTime':
      localizedReason = rawValue
        ? `Invalid assignment time format "${rawValue}" (expected HH:MM).`
        : 'Assignment time is empty.';
      break;
    case 'assignmentIssue': {
      const [, duration, threshold] = /\((\d+) دقيقة\) تجاوزت (\d+) دقيقة/.exec(reason) || [];
      localizedReason = duration && threshold
        ? `Entry-to-assignment duration (${duration} min) exceeds ${threshold} min; explain the delay.`
        : 'Explain the assignment delay.';
      break;
    }
    case 'duplicate': {
      const existing = /رقم CCB \/ أمر العمل (.+?) مسجل مسبقاً \((.+?) · (.+?)\) ولا يمكن إضافته أكثر من مرة/.exec(reason);
      const withinFile = /رقم CCB \/ أمر العمل (.+?) مكرر داخل الملف \(ورد سابقاً في (.+?) · صف (\d+)\) ولا يمكن إضافته أكثر من مرة/.exec(reason);
      if (existing) localizedReason = `CCB / work order ${existing[1]} is already registered (${existing[2]} · ${existing[3]}) and cannot be added twice.`;
      else if (withinFile) localizedReason = `CCB / work order ${withinFile[1]} is duplicated in this file (first seen in ${withinFile[2]} · row ${withinFile[3]}) and cannot be added twice.`;
      break;
    }
  }

  const suggestedValue = issue.suggestedValue === 'تحديث السجل الموجود أو تجاهل الصف'
    ? 'Update the existing record or skip the row'
    : issue.suggestedValue === 'تجاهل الصف المكرر أو تغيير رقم CCB'
      ? 'Skip the duplicate row or change the CCB number'
      : issue.suggestedValue;
  return { ...issue, label, reason: localizedReason, suggestedValue };
}

/** Translate only fixed application validation text; preserve custom field titles. */
export function localizeExcelReviewValidationError(
  message: string,
  language: SupportedLanguage,
): string {
  if (language !== 'en') return message;
  let match = /^يرجى إدخال (.+)\.$/.exec(message);
  if (match) return `Please enter ${match[1]}.`;
  match = /^يرجى اختيار أو كتابة (.+)\.$/.exec(message);
  if (match) return `Please select or enter ${match[1]}.`;
  if (message === 'رقم أمر العمل \\ العملية يجب أن يحتوي على أرقام فقط.') return 'Work-order number must contain digits only.';
  match = /^رقم أمر العمل \\ العملية يجب أن يتكون من 14 خانة \(الحالي: (\d+)\)\.$/.exec(message);
  if (match) return `Work-order number must contain 14 digits (currently ${match[1]}).`;
  if (message === 'صيغة تاريخ العملية يجب أن تكون DD-MM-YYYY.') return 'Operation date must use DD-MM-YYYY.';
  if (message === 'صيغة وقت بدء العملية يجب أن تكون 24 ساعة HH:MM.') return 'Operation start time must use 24-hour HH:MM format.';
  if (message === 'صيغة وقت الاستلام بالواتساب يجب أن تكون 24 ساعة HH:MM.') return 'WhatsApp received time must use 24-hour HH:MM format.';
  if (message === 'صيغة تاريخ الإسناد يجب أن تكون DD-MM-YYYY.') return 'Assignment date must use DD-MM-YYYY.';
  if (message === 'صيغة وقت إسناد العملية يجب أن تكون 24 ساعة HH:MM.') return 'Assignment time must use 24-hour HH:MM format.';
  match = /^مدة التسجيل & للإسناد \((\d+) دقيقة\) تجاوزت (\d+) دقيقة — يجب توضيح سبب التأخير \((.+)\)\.$/.exec(message);
  if (match) return `Entry-to-assignment duration (${match[1]} min) exceeds ${match[2]} min — explain the delay (${match[3]}).`;
  return message;
}
