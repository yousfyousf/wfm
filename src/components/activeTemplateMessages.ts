const validationMessages: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
  [/^صيغة التاريخ يجب أن تكون DD-MM-YYYY\.$/, () => 'Date must use DD-MM-YYYY format.'],
  [/^يرجى اختيار (.+) من القائمة المعتمدة \(لا يمكن تركها فارغة\)\.$/, (m) => `Select ${m[1]} from the approved list; this field is required.`],
  [/^(.+?) "(.*?)" غير مدرج في القائمة المعتمدة\. اختر مدينة\/قرية من القائمة أو أضفها للقائمة أولاً\.$/, (m) => `${m[1]} "${m[2]}" is not in the approved list. Choose a city/village from the list or add it first.`],
  [/^قرائة الفلومياتر يجب أن تكون رقماً صالحاً \(أو اتركها فارغة للترحيل التلقائي\)\.$/, () => 'Meter reading must be a valid number, or leave it empty for automatic carry-forward.'],
  [/^الحقل "(.*?)" يجب أن يحتوي على رقم صالح\.$/, (m) => `Field "${m[1]}" must contain a valid number.`],
  [/^الحقل "(.*?)" يجب أن يكون بصيغة DD-MM-YYYY\.$/, (m) => `Field "${m[1]}" must use DD-MM-YYYY format.`],
  [/^يرجى تحديد صف واحد على الأقل لتطبيق التعديل الجماعي\.$/, () => 'Select at least one row to apply the bulk update.'],
  [/^يرجى إدخال قيمة جديدة أو تفعيل خيار إفراغ الحقل\.$/, () => 'Enter a new value or enable the clear-field option.'],
  [/^صيغة الوقت يجب أن تكون HH:MM \(نظام 24 ساعة\)\.$/, () => 'Time must use HH:MM format (24-hour clock).'],
  [/^القيمة للحقل "(.*?)" يجب أن تكون رقماً صالحاً\.$/, (m) => `The value for field "${m[1]}" must be a valid number.`],
  [/^يرجى تحديد خلية قابلة للتحرير واحدة على الأقل\.$/, () => 'Select at least one editable cell.'],
  [/^يرجى إدخال رقم (.+)\.$/, (m) => `Please enter a number for ${m[1]}.`],
  [/^يرجى إدخال (.+)\.$/, (m) => `Please enter ${m[1]}.`],
  [/^يرجى اختيار أو كتابة (.+)\.$/, (m) => `Please select or enter ${m[1]}.`],
  [/^رقم أمر العمل \\ العملية يجب أن يحتوي على أرقام فقط\.$/, () => 'The work order / operation number must contain digits only.'],
  [/^رقم أمر العمل \\ العملية يجب أن يتكون من 14 خانة \(الحالي: (\d+)\)\.$/, (m) => `The work order / operation number must contain 14 digits (current: ${m[1]}).`],
  [/^صيغة تاريخ العملية يجب أن تكون DD-MM-YYYY\.$/, () => 'Operation date must use DD-MM-YYYY format.'],
  [/^صيغة وقت بدء العملية يجب أن تكون 24 ساعة HH:MM\.$/, () => 'Operation start time must use 24-hour HH:MM format.'],
  [/^صيغة وقت الاستلام بالواتساب يجب أن تكون 24 ساعة HH:MM\.$/, () => 'WhatsApp received time must use 24-hour HH:MM format.'],
  [/^صيغة تاريخ الإسناد يجب أن تكون DD-MM-YYYY\.$/, () => 'Assignment date must use DD-MM-YYYY format.'],
  [/^صيغة وقت إسناد العملية يجب أن تكون 24 ساعة HH:MM\.$/, () => 'Assignment time must use 24-hour HH:MM format.'],
  [/^مدة التسجيل & للإسناد \((\d+) دقيقة\) تجاوزت (\d+) دقيقة — يجب توضيح سبب التأخير \((.+)\)\.$/, (m) => `The registration-to-assignment time (${m[1]} min) exceeded ${m[2]} min — explain the delay in ${m[3]}.`],
  [/^هذا السجل مسجل ومطابق تماماً في المحتوى والتاريخ بالفعل \(تم منع التكرار تلقائياً\)\.$/, () => 'This exact record is already registered for this date; duplicate entry was prevented.'],
  [/^تم رصد سجل مطابق تماماً في البيانات والتاريخ — تم منعه لمنع التكرار\.$/, () => 'An exact match for this record and date was found; duplicate entry was prevented.'],
  [/^(.+?) \((.*?)\) مسجل مسبقاً في هذا القالب \((.*?) · (.*?)\)\.$/, (m) => `${m[1]} (${m[2]}) is already registered in this template (${m[3]} · ${m[4]}).`],
  [/^مدة التسجيل & للإسناد \((\d+) دقيقة\) تجاوزت (\d+) دقيقة — يجب كتابة المبرر قبل الحفظ\.$/, (m) => `The registration-to-assignment time (${m[1]} min) exceeded ${m[2]} min — enter a reason before saving.`],
  [/^اسم العمود مطلوب$|^يرجى كتابة اسم العمود المخصص\.$|^لا يمكن ترك اسم العمود فارغاً\.$/, () => 'A column name is required.'],
  [/^يوجد عمود بنفس هذا الاسم بالفعل\.$|^يوجد عمود آخر بنفس هذا الاسم\.$/, () => 'A column with this name already exists.'],
];

/** Translate known app-owned validation wording while retaining template/user-provided labels and values. */
export function localizeActiveTemplateValidationMessage(message: string, isEn: boolean): string {
  if (!isEn || !/[\u0600-\u06ff]/.test(message)) return message;
  for (const [pattern, translate] of validationMessages) {
    const match = message.match(pattern);
    if (match) return translate(match);
  }
  return 'Please review the highlighted fields and try again.';
}

export function localizeActiveTemplateImportWarning(message: string, isEn: boolean): string {
  const largeImages = message.match(/^تم رصد (\d+) صورة مدمجة بحجم كبير تتجاوز حد المزامنة الفورية — تم الاحتفاظ بجميع السجلات وقد تُستثنى الصور الكبيرة عند الرفع السحابي\.$/);
  if (largeImages) {
    return isEn
      ? `${largeImages[1]} embedded image(s) exceed the immediate sync size limit. All records were kept; large images may be excluded from cloud upload.`
      : message;
  }
  return isEn
    ? 'Some imported images could not be synchronized. Review the import details before continuing.'
    : 'تعذرت مزامنة بعض الصور المضمنة. راجع تفاصيل الاستيراد قبل المتابعة.';
}

export function localizeActiveTemplateCopy(arabic: string, english: string, isEn: boolean): string {
  return isEn ? english : arabic;
}
