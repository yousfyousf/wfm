import React from 'react';
import {
  EXCEL_HEADER_FONTS,
  formatNumberForStyle,
  type ExcelTableStyleConfig,
} from '../utils/excelStyleConfig';

interface ExcelStyleControlsProps {
  config: ExcelTableStyleConfig;
  effectiveHeaderColor: string;
  isEn: boolean;
  onChange: (next: ExcelTableStyleConfig) => void;
  previewHeaders?: string[];
}

const inputCls =
  'rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-800 dark:text-slate-100';
const labelCls = 'text-[11px] font-bold text-slate-600 dark:text-slate-300';

/**
 * خيارات «تنسيق Excel» الكاملة مع معاينة حية.
 * كل خيار يُحفظ فوراً ويُطبَّق على لوحة البلاغات وملف Excel المُصدَّر معاً.
 */
export const ExcelStyleControls: React.FC<ExcelStyleControlsProps> = ({
  config,
  effectiveHeaderColor,
  isEn,
  onChange,
  previewHeaders,
}) => {
  const set = <K extends keyof ExcelTableStyleConfig>(
    key: K,
    value: ExcelTableStyleConfig[K]
  ) => onChange({ ...config, [key]: value });

  const toggles: Array<{
    key: keyof ExcelTableStyleConfig;
    ar: string;
    en: string;
  }> = [
    { key: 'showGridlines', ar: 'إظهار حدود الشبكة للخلايا', en: 'Show cell gridlines & borders' },
    { key: 'zebraStriping', ar: 'تظليل الصفوف المتناوبة (Zebra)', en: 'Alternating row shading' },
    { key: 'freezeHeader', ar: 'تجميد صف الترويسة عند التمرير', en: 'Freeze top header row' },
    { key: 'autoColumnWidth', ar: 'توسيع عرض الأعمدة تلقائياً', en: 'Auto-fit column widths' },
    { key: 'includeSummaryRow', ar: 'إضافة صف الإجمالي والمتوسط بالأسفل', en: 'Append Summary & Totals row' },
    { key: 'showBannerRow', ar: 'إضافة صف عنوان مدمج أعلى الجدول داخل الملف', en: 'Add merged report banner row at top' },
    { key: 'includeExportDateInBanner', ar: 'إضافة تاريخ التصدير داخل البانر', en: 'Stamp export date in banner row' },
    { key: 'highlightOverdueRows', ar: 'تظليل الصفوف المتأخرة عن الحد تلقائياً', en: 'Highlight overdue rows automatically' },
    { key: 'headerBold', ar: 'خط الترويسة عريض', en: 'Bold header text' },
    { key: 'wrapText', ar: 'التفاف النص داخل الخلايا', en: 'Wrap text in cells' },
    { key: 'autoFilter', ar: 'فلاتر تلقائية على الترويسة', en: 'AutoFilter on header row' },
    { key: 'pageNumbers', ar: 'ترقيم الصفحات عند الطباعة', en: 'Print page numbers' },
    { key: 'fitToPage', ar: 'ملاءمة الجدول لعرض الصفحة', en: 'Fit sheet to page width' },
    { key: 'repeatHeaderRow', ar: 'تكرار الترويسة في كل صفحة مطبوعة', en: 'Repeat header on each printed page' },
  ];

  const headers =
    previewHeaders && previewHeaders.length > 0
      ? previewHeaders.slice(0, 4)
      : isEn
        ? ['#', 'Contractor', 'Work Order', 'Delay']
        : ['م', 'المقاول', 'أمر العمل', 'الإسناد'];

  const borderCss =
    config.borderStyle === 'none' || !config.showGridlines
      ? 'none'
      : `${config.borderStyle === 'medium' ? 2 : 1}px solid ${config.borderColor}`;

  return (
    <div className="space-y-4" data-testid="excel-style-controls">
      {/* Toggles */}
      <div className="ui-fade-slide-in grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        {toggles.map((opt) => (
          <label
            key={opt.key}
            className="flex items-center justify-between gap-2 glass-subtle rounded-xl px-3.5 py-2.5 cursor-pointer"
          >
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {isEn ? opt.en : opt.ar}
            </span>
            <input
              type="checkbox"
              data-testid={`excel-style-toggle-${opt.key}`}
              checked={Boolean(config[opt.key])}
              onChange={(e) => set(opt.key, e.target.checked as never)}
              className="w-4 h-4 accent-sky-600 rounded"
            />
          </label>
        ))}
      </div>

      {/* Fonts, borders, alignment */}
      <div className="ui-fade-slide-in glass-subtle rounded-xl p-4 space-y-3" style={{ animationDelay: "60ms" }}>
        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
          {isEn ? 'Fonts, Borders & Alignment' : 'الخطوط والحدود والمحاذاة'}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Header font' : 'خط الترويسة'}</span>
            <select
              data-testid="excel-style-header-font"
              className={`${inputCls} w-full`}
              value={config.headerFontName}
              onChange={(e) => set('headerFontName', e.target.value as never)}
            >
              {EXCEL_HEADER_FONTS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelCls}>
              {isEn ? 'Header size' : 'حجم خط الترويسة'} ({config.headerFontSize})
            </span>
            <input
              type="range"
              min={9}
              max={18}
              step={1}
              data-testid="excel-style-header-size"
              className="w-full accent-sky-600"
              value={config.headerFontSize}
              onChange={(e) => set('headerFontSize', Number(e.target.value))}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>
              {isEn ? 'Body size' : 'حجم خط البيانات'} ({config.bodyFontSize})
            </span>
            <input
              type="range"
              min={8}
              max={16}
              step={1}
              data-testid="excel-style-body-size"
              className="w-full accent-sky-600"
              value={config.bodyFontSize}
              onChange={(e) => set('bodyFontSize', Number(e.target.value))}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Header text color' : 'لون خط الترويسة'}</span>
            <input
              type="color"
              data-testid="excel-style-header-font-color"
              className="w-full h-8 rounded-lg cursor-pointer bg-transparent border-0"
              value={config.headerFontColor}
              onChange={(e) => set('headerFontColor', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Border thickness' : 'سماكة الحدود'}</span>
            <select
              data-testid="excel-style-border-style"
              className={`${inputCls} w-full`}
              value={config.borderStyle}
              onChange={(e) => set('borderStyle', e.target.value as never)}
            >
              <option value="hair">{isEn ? 'Hairline' : 'رفيعة جداً'}</option>
              <option value="thin">{isEn ? 'Thin' : 'رفيعة'}</option>
              <option value="medium">{isEn ? 'Medium' : 'متوسطة'}</option>
              <option value="none">{isEn ? 'None' : 'بدون حدود'}</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Border color' : 'لون الحدود'}</span>
            <input
              type="color"
              data-testid="excel-style-border-color"
              className="w-full h-8 rounded-lg cursor-pointer bg-transparent border-0"
              value={config.borderColor}
              onChange={(e) => set('borderColor', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Body text color' : 'لون نص البيانات'}</span>
            <input
              type="color"
              data-testid="excel-style-body-font-color"
              className="w-full h-8 rounded-lg cursor-pointer bg-transparent border-0"
              value={config.bodyFontColor}
              onChange={(e) => set('bodyFontColor', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Zebra row color' : 'لون الصفوف المتناوبة'}</span>
            <input
              type="color"
              data-testid="excel-style-zebra-color"
              className="w-full h-8 rounded-lg cursor-pointer bg-transparent border-0"
              value={config.zebraColor}
              onChange={(e) => set('zebraColor', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Summary row color' : 'لون صف الإجمالي'}</span>
            <input
              type="color"
              data-testid="excel-style-summary-color"
              className="w-full h-8 rounded-lg cursor-pointer bg-transparent border-0"
              value={config.summaryRowColor}
              onChange={(e) => set('summaryRowColor', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Overdue row color' : 'لون الصفوف المتأخرة'}</span>
            <input
              type="color"
              data-testid="excel-style-overdue-color"
              className="w-full h-8 rounded-lg cursor-pointer bg-transparent border-0"
              value={config.overdueRowColor}
              onChange={(e) => set('overdueRowColor', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Header alignment' : 'محاذاة الترويسة'}</span>
            <select
              data-testid="excel-style-header-align"
              className={`${inputCls} w-full`}
              value={config.headerTextAlign}
              onChange={(e) => set('headerTextAlign', e.target.value as never)}
            >
              <option value="center">{isEn ? 'Center' : 'وسط'}</option>
              <option value="right">{isEn ? 'Right' : 'يمين'}</option>
              <option value="left">{isEn ? 'Left' : 'يسار'}</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Text alignment' : 'محاذاة النص'}</span>
            <select
              data-testid="excel-style-text-align"
              className={`${inputCls} w-full`}
              value={config.textAlign}
              onChange={(e) => set('textAlign', e.target.value as never)}
            >
              <option value="center">{isEn ? 'Center' : 'وسط'}</option>
              <option value="right">{isEn ? 'Right' : 'يمين'}</option>
              <option value="left">{isEn ? 'Left' : 'يسار'}</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Sheet direction' : 'اتجاه الورقة'}</span>
            <select
              data-testid="excel-style-sheet-direction"
              className={`${inputCls} w-full`}
              value={config.sheetDirection}
              onChange={(e) => set('sheetDirection', e.target.value as never)}
            >
              <option value="auto">{isEn ? 'Auto (app language)' : 'تلقائي (لغة البرنامج)'}</option>
              <option value="rtl">RTL</option>
              <option value="ltr">LTR</option>
            </select>
          </label>
        </div>
      </div>

      {/* Dimensions, freeze, numbers */}
      <div className="ui-fade-slide-in glass-subtle rounded-xl p-4 space-y-3" style={{ animationDelay: "120ms" }}>
        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
          {isEn ? 'Dimensions, Freeze & Numbers' : 'الأبعاد والتجميد والأرقام'}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <label className="space-y-1">
            <span className={labelCls}>
              {isEn ? 'Header height' : 'ارتفاع الترويسة'} ({config.headerRowHeight > 0 ? config.headerRowHeight : isEn ? 'Auto' : 'تلقائي'})
            </span>
            <input
              type="range"
              min={0}
              max={64}
              step={2}
              data-testid="excel-style-header-height"
              className="w-full accent-sky-600"
              value={config.headerRowHeight}
              onChange={(e) => {
                const v = Number(e.target.value);
                set('headerRowHeight', v > 0 && v < 20 ? 20 : v);
              }}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>
              {isEn ? 'Row height' : 'ارتفاع الصفوف'} ({config.rowHeight})
            </span>
            <input
              type="range"
              min={16}
              max={48}
              step={2}
              data-testid="excel-style-row-height"
              className="w-full accent-sky-600"
              value={config.rowHeight}
              onChange={(e) => set('rowHeight', Number(e.target.value))}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>
              {isEn ? 'Column width' : 'عرض الأعمدة'} ({Math.round(config.columnWidthScale * 100)}%)
            </span>
            <input
              type="range"
              min={60}
              max={180}
              step={5}
              data-testid="excel-style-column-scale"
              className="w-full accent-sky-600"
              value={Math.round(config.columnWidthScale * 100)}
              onChange={(e) => set('columnWidthScale', Number(e.target.value) / 100)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Freeze columns' : 'تجميد أعمدة من البداية'}</span>
            <select
              data-testid="excel-style-freeze-columns"
              className={`${inputCls} w-full`}
              value={config.freezeColumns}
              onChange={(e) => set('freezeColumns', Number(e.target.value))}
            >
              {[0, 1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? (isEn ? 'None' : 'بدون') : n}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Number format' : 'تنسيق الأرقام'}</span>
            <select
              data-testid="excel-style-number-format"
              className={`${inputCls} w-full`}
              value={config.numberFormat}
              onChange={(e) => set('numberFormat', e.target.value as never)}
            >
              <option value="general">{isEn ? 'General (1234)' : 'عام (1234)'}</option>
              <option value="thousands">{isEn ? 'Thousands (1,234)' : 'فواصل آلاف (1,234)'}</option>
              <option value="two_decimals">{isEn ? 'Two decimals (1,234.00)' : 'رقمان عشريان (1,234.00)'}</option>
            </select>
          </label>
        </div>
      </div>

      {/* Print setup */}
      <div className="ui-fade-slide-in glass-subtle rounded-xl p-4 space-y-3" style={{ animationDelay: "180ms" }}>
        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
          {isEn ? 'Print Setup' : 'إعدادات الطباعة والتقرير'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Report title (print & banner)' : 'عنوان التقرير (للطباعة والبانر)'}</span>
            <input
              type="text"
              data-testid="excel-style-print-title"
              className={`${inputCls} w-full`}
              value={config.printTitle}
              maxLength={80}
              placeholder={isEn ? 'e.g. Monthly reports' : 'مثال: تقرير البلاغات الشهري'}
              onChange={(e) => set('printTitle', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Banner subtitle (optional)' : 'عنوان فرعي داخل البانر (اختياري)'}</span>
            <input
              type="text"
              data-testid="excel-style-banner-subtitle"
              className={`${inputCls} w-full`}
              value={config.bannerSubtitle}
              maxLength={120}
              placeholder={isEn ? 'e.g. Operations division' : 'مثال: قطاع التشغيل والصيانة'}
              onChange={(e) => set('bannerSubtitle', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Custom sheet tab name' : 'اسم ورقة الإكسيل (اختياري)'}</span>
            <input
              type="text"
              data-testid="excel-style-sheet-name"
              className={`${inputCls} w-full`}
              value={config.customSheetName}
              maxLength={31}
              placeholder={isEn ? 'Max 31 chars (auto-sanitized)' : 'حتى 31 حرفاً (يُنظَّف تلقائياً)'}
              onChange={(e) => set('customSheetName', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Print footer text' : 'نص تذييل الطباعة'}</span>
            <input
              type="text"
              data-testid="excel-style-print-footer"
              className={`${inputCls} w-full`}
              value={config.printFooter}
              maxLength={80}
              placeholder={isEn ? 'e.g. Operations dept.' : 'مثال: إدارة التشغيل'}
              onChange={(e) => set('printFooter', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Summary row label' : 'تسمية صف الإجمالي'}</span>
            <input
              type="text"
              data-testid="excel-style-summary-label"
              className={`${inputCls} w-full`}
              value={config.summaryLabel}
              maxLength={40}
              placeholder={isEn ? 'Default: Total' : 'افتراضي: الإجمالي'}
              onChange={(e) => set('summaryLabel', e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Page orientation' : 'اتجاه الصفحة'}</span>
            <select
              data-testid="excel-style-print-orientation"
              className={`${inputCls} w-full`}
              value={config.printOrientation}
              onChange={(e) => set('printOrientation', e.target.value as never)}
            >
              <option value="landscape">{isEn ? 'Landscape' : 'أفقي'}</option>
              <option value="portrait">{isEn ? 'Portrait' : 'عمودي'}</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelCls}>{isEn ? 'Paper size' : 'حجم الورقة'}</span>
            <select
              data-testid="excel-style-paper-size"
              className={`${inputCls} w-full`}
              value={config.paperSize}
              onChange={(e) => set('paperSize', e.target.value as never)}
            >
              <option value="A4">A4</option>
              <option value="A3">A3</option>
              <option value="Letter">Letter</option>
            </select>
          </label>
        </div>
      </div>

      {/* Live preview: mirrors board + exported sheet */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
          {isEn
            ? 'Live preview (applies to the board and the exported file):'
            : 'معاينة حية (تُطبق على اللوحة وملف Excel معاً):'}
        </div>
        {config.printTitle && (
          <div
            data-testid="excel-style-preview-title"
            className="text-center text-sm font-bold text-slate-800 dark:text-slate-100"
          >
            {config.printTitle}
          </div>
        )}
        <div
          className="rounded-xl overflow-hidden border border-slate-300 dark:border-slate-600/80 bg-white text-slate-900 shadow-md"
          dir={config.sheetDirection === 'ltr' ? 'ltr' : config.sheetDirection === 'rtl' ? 'rtl' : undefined}
        >
          <table className="w-full border-collapse" style={{ fontFamily: `'${config.headerFontName}', sans-serif` }}>
            <thead>
              {config.showBannerRow && (
                <tr
                  data-testid="excel-style-preview-banner"
                  style={{
                    backgroundColor: effectiveHeaderColor,
                    color: config.headerFontColor,
                    fontSize: Math.min(20, config.headerFontSize + 2),
                    fontWeight: 700,
                  }}
                >
                  <th
                    colSpan={headers.length}
                    className="px-2 py-2 text-center"
                    style={{ border: borderCss }}
                  >
                    {[
                      config.printTitle || (isEn ? 'Report Title' : 'تقرير البلاغات'),
                      config.bannerSubtitle,
                      config.includeExportDateInBanner
                        ? (() => {
                            const d = new Date();
                            const stamp = `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
                            return isEn ? `Exported ${stamp}` : `تاريخ التصدير: ${stamp}`;
                          })()
                        : '',
                    ]
                      .filter(Boolean)
                      .join('  —  ')}
                  </th>
                </tr>
              )}
              <tr
                style={{
                  backgroundColor: effectiveHeaderColor,
                  color: config.headerFontColor,
                  fontSize: config.headerFontSize + 1,
                  fontWeight: config.headerBold ? 700 : 400,
                }}
              >
                {headers.map((h, i) => (
                  <th
                    key={`${h}-${i}`}
                    className="px-2"
                    style={{
                      border: borderCss,
                      textAlign: config.headerTextAlign,
                      height:
                        config.headerRowHeight > 0
                          ? Math.round(config.headerRowHeight * 1.25)
                          : Math.round(config.rowHeight * 1.4),
                      minWidth: Math.round(70 * config.columnWidthScale),
                    }}
                  >
                    {h}
                    {config.autoFilter ? ' ▾' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody style={{ fontSize: config.bodyFontSize + 1.5, color: config.bodyFontColor }}>
              {[1, 2, 3].map((rowIdx) => (
                <tr
                  key={rowIdx}
                  style={{
                    backgroundColor:
                      config.highlightOverdueRows && rowIdx === 2
                        ? config.overdueRowColor
                        : config.zebraStriping && rowIdx % 2 === 0
                          ? config.zebraColor
                          : '#FFFFFF',
                    height: Math.round(config.rowHeight * 1.4),
                  }}
                >
                  <td style={{ border: borderCss, textAlign: config.textAlign }} className="px-2">
                    {rowIdx}
                  </td>
                  <td
                    style={{
                      border: borderCss,
                      textAlign: config.textAlign,
                      whiteSpace: config.wrapText ? 'normal' : 'nowrap',
                    }}
                    className="px-2"
                  >
                    {isEn ? `Contractor ${rowIdx}` : `مقاول ${rowIdx}`}
                  </td>
                  <td style={{ border: borderCss, textAlign: config.textAlign }} className="px-2 font-mono-num">
                    WO-20{rowIdx}4
                  </td>
                  <td style={{ border: borderCss, textAlign: config.textAlign }} className="px-2 font-mono-num">
                    {formatNumberForStyle(rowIdx * 1234, config)}
                  </td>
                </tr>
              ))}
              {config.includeSummaryRow && (
                <tr
                  style={{
                    backgroundColor: config.summaryRowColor,
                    color: effectiveHeaderColor,
                    height: Math.round(config.rowHeight * 1.4),
                  }}
                  className="font-bold"
                >
                  <td style={{ border: borderCss, textAlign: config.textAlign }} className="px-2">
                    {config.summaryLabel.trim() || (isEn ? 'Total' : 'الإجمالي')}
                  </td>
                  <td style={{ border: borderCss, textAlign: config.textAlign }} className="px-2">
                    {isEn ? '3 records' : '3 سجل'}
                  </td>
                  <td style={{ border: borderCss, textAlign: config.textAlign }} className="px-2">
                    {config.highlightOverdueRows
                      ? isEn
                        ? 'Overdue: 1'
                        : 'متأخرة: 1'
                      : ''}
                  </td>
                  <td style={{ border: borderCss, textAlign: config.textAlign }} className="px-2 font-mono-num">
                    {formatNumberForStyle(2468, config)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {config.customSheetName && (
            <div className="border-t border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-semibold text-slate-600 flex items-center gap-1.5">
              <span>{isEn ? 'Sheet tab:' : 'اسم الورقة:'}</span>
              <span className="font-bold text-slate-800">{config.customSheetName}</span>
            </div>
          )}
        </div>
        {(config.printFooter || config.pageNumbers) && (
          <div className="text-center text-[11px] text-slate-500 dark:text-slate-400">
            {[config.printFooter, config.pageNumbers ? '1 / 1' : '']
              .filter(Boolean)
              .join('  ·  ')}
          </div>
        )}
      </div>
    </div>
  );
};
