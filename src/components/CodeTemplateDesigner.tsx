import React, { Suspense, lazy, useMemo, useState } from 'react';
const CodeDesignedTemplateView = lazy(() =>
  import('./CodeDesignedTemplateView').then((m) => ({ default: m.CodeDesignedTemplateView }))
);
import { CheckCircle2, Code2 } from 'lucide-react';
import type { PublicSharedTemplate } from '../utils/templatesClient';
import {
  CODE_TEMPLATE_EXAMPLE,
  parseCodeTemplateDefinition,
} from '../utils/flowmeterMonthlyTemplate';
import { useLanguage } from '../utils/i18n';

/**
 * تصميم قالب بالكود: تعريف JSON تعريفي آمن فقط.
 * لا يُنفَّذ أي كود JavaScript من المستخدم لأسباب أمنية.
 */
export const CodeTemplateDesigner: React.FC<{
  isEn?: boolean;
  onApplyTemplate: (tpl: PublicSharedTemplate) => void | Promise<void>;
}> = (props) => {
  const { onApplyTemplate } = props;
  const { language, dir } = useLanguage();
  const isEn = language === 'en';
  const [code, setCode] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const validation = useMemo(
    () => (code.trim() ? parseCodeTemplateDefinition(code) : null),
    [code]
  );

  const handleSave = () => {
    setSubmitted(true);
    if (!validation?.ok || !validation.definition) return;
    const def = validation.definition;
    const now = new Date().toISOString();
    onApplyTemplate({
      id: `code_tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      kind: 'code',
      codeDefinition: def,
      name: def.name,
      description: def.description || '',
      category: 'custom',
      programName: def.name,
      columnTitles: {},
      customColumns: def.columns.map((c) => ({ id: c.id, name: c.name, type: c.type })),
      createdByName: isEn ? 'Code-designed template' : 'قالب مصمم بالكود',
      createdAt: now,
      updatedAt: now,
      isActive: true,
      trialsCount: 0,
    });
  };

  return (
    <div
      data-testid="code-template-designer"
      className="glass-subtle rounded-2xl p-4 space-y-3 border border-violet-500/30"
      dir={dir}
      lang={language}
    >
      <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
        <Code2 className="w-4 h-4 text-violet-500" />
        <span>{isEn ? 'Design a Template with Code (JSON)' : 'تصميم قالب بالكود (JSON)'}</span>
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
        {isEn
          ? 'Paste declarative JSON that builds the whole page: name, columns, rows, indicators, and page.sections (indicators, bar/line/pie charts, table, text) with theme and span. Preview below before saving. Arbitrary JavaScript is never executed.'
          : 'الصق JSON تعريفياً يبني الصفحة كاملة: الاسم والأعمدة والصفوف والمؤشرات، وقسم page.sections للمؤشرات والرسوم (أعمدة/خطي/دائري) والجدول والنص، مع السمة وعرض كل قسم. عاين الصفحة بالأسفل قبل الحفظ. لا يُنفَّذ أي JavaScript عشوائي.'}
      </p>
      <textarea
        data-testid="code-template-json-input"
        value={code}
        onChange={(e) => { setCode(e.target.value); setSubmitted(false); }}
        dir="ltr"
        rows={10}
        spellCheck={false}
        placeholder={CODE_TEMPLATE_EXAMPLE}
        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-[11px] font-mono text-start"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="code-template-example-btn"
          onClick={() => { setCode(CODE_TEMPLATE_EXAMPLE); setSubmitted(false); }}
          className="rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-xs font-bold text-violet-700 dark:text-violet-300"
        >
          {isEn ? 'Load Example' : 'تحميل مثال جاهز'}
        </button>
        <button
          type="button"
          data-testid="code-template-save-btn"
          onClick={handleSave}
          className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{isEn ? 'Validate, Preview & Add Template' : 'تحقق ومعاينة وإضافة القالب'}</span>
        </button>
      </div>

      {validation && !validation.ok && (submitted || code.trim().length > 2) && (
        <div data-testid="code-template-errors" className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300 space-y-1">
          {validation.errors.map((err, i) => (
            <div key={i}>• {err}</div>
          ))}
        </div>
      )}

      {validation?.ok && validation.definition && (
        <div data-testid="code-template-preview" className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-[11px] space-y-1">
          <div className="font-bold text-emerald-800 dark:text-emerald-200">
            {isEn ? 'Preview:' : 'معاينة:'} {validation.definition.name}
          </div>
          <div>
            {isEn ? 'Columns' : 'الأعمدة'}: {validation.definition.columns.map((c) => `${c.name} (${c.type})`).join('، ')}
          </div>
          <div>
            {isEn ? 'Rows' : 'الصفوف/المناطق'}: {validation.definition.rows.length > 0 ? validation.definition.rows.join('، ') : (isEn ? 'one default row' : 'صف افتراضي واحد')}
          </div>
          <div>
            {isEn ? 'Indicators' : 'المؤشرات'}: {validation.definition.indicators.length > 0
              ? validation.definition.indicators.map((i) => i.label || `${i.column} (${i.kind})`).join('، ')
              : (isEn ? 'none' : 'لا يوجد')}
          </div>
          <div>
            {isEn ? 'Page sections' : 'أقسام الصفحة'}: {validation.definition.page?.sections.length
              ? validation.definition.page.sections.map((sec) => `${sec.title || sec.id} (${sec.type})`).join('، ')
              : (isEn ? 'indicators + table (default)' : 'مؤشرات + جدول (افتراضي)')}
          </div>
        </div>
      )}
      {validation?.ok && validation.definition && (
        <div data-testid="code-template-page-preview" className="rounded-2xl border border-sky-500/30 p-3 space-y-2">
          <div className="text-[11px] font-extrabold">{isEn ? 'Page preview before saving' : 'معاينة الصفحة قبل الحفظ'}</div>
          <Suspense fallback={<div className="text-[11px]">…</div>}>
            <CodeDesignedTemplateView
              templateTabId="code-template-preview"
              definition={validation.definition}
              preview
            />
          </Suspense>
        </div>
      )}
    </div>
  );
};
