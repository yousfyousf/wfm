import React from 'react';
import { PublicSharedTemplate } from '../utils/templatesClient';
import { useLanguage } from '../utils/i18n';
import { Sparkles, CheckCircle2, Layers, Table, BarChart3, Trash2 } from 'lucide-react';

interface ActiveTemplateInspectionViewProps {
  templateTab: {
    id: string;
    name: string;
    template: PublicSharedTemplate;
  };
  onRemoveTab: (id: string) => void;
  onSwitchToWorkspace: () => void;
}

export const ActiveTemplateInspectionView: React.FC<ActiveTemplateInspectionViewProps> = ({
  templateTab,
  onRemoveTab,
  onSwitchToWorkspace,
}) => {
  const { language, isRtl } = useLanguage();
  const tpl = templateTab.template;

  return (
    <div className="max-w-[1200px] mx-auto px-4 py-6" dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="glass-surface rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-white/10 shadow-xl relative overflow-hidden">
        {/* Header Ribbon */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200/60 dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1E3A5F] to-sky-600 flex items-center justify-center text-white shadow-lg">
              <Sparkles className="w-6 h-6 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-100 dark:bg-sky-950/80 text-[#1E3A5F] dark:text-sky-300">
                  {tpl.category || 'قالب مخصص'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {tpl.createdByName ? `بواسطة: ${tpl.createdByName}` : ''}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {tpl.name}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSwitchToWorkspace}
              className="px-4 py-2 rounded-xl bg-[#1E3A5F] text-white hover:bg-[#152945] font-semibold text-xs sm:text-sm shadow-md transition-colors cursor-pointer"
            >
              {language === 'en' ? 'Back to Workspace' : 'العودة للوحة البلاغات'}
            </button>
            <button
              type="button"
              onClick={() => onRemoveTab(templateTab.id)}
              className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 hover:bg-rose-100 font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <Trash2 className="w-4 h-4" />
              <span>{language === 'en' ? 'Remove Tab' : 'حذف التبويب'}</span>
            </button>
          </div>
        </div>

        {/* Description */}
        {tpl.description && (
          <div className="mt-6 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-white/5">
            <h2 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              {language === 'en' ? 'Description' : 'وصف القالب'}
            </h2>
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              {tpl.description}
            </p>
          </div>
        )}

        {/* Grid Stats / Sections */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-6">
          {/* Custom Columns Section */}
          <div className="glass-subtle rounded-2xl p-5 border border-slate-200/60 dark:border-white/10">
            <div className="flex items-center gap-2 mb-3 text-[#1E3A5F] dark:text-sky-300 font-bold text-sm">
              <Layers className="w-4.5 h-4.5" />
              <span>{language === 'en' ? 'Custom Columns' : 'الأعمدة المخصصة'} ({tpl.customColumns?.length || 0})</span>
            </div>
            {tpl.customColumns && tpl.customColumns.length > 0 ? (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {tpl.customColumns.map((col, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs p-2 rounded-xl bg-white/60 dark:bg-slate-900/60 border border-slate-200/40 dark:border-white/5">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{col.name}</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {col.type}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                {language === 'en' ? 'No custom columns defined' : 'لا توجد أعمدة مخصصة في هذا القالب'}
              </p>
            )}
          </div>

          {/* Column Titles Mapping */}
          <div className="glass-subtle rounded-2xl p-5 border border-slate-200/60 dark:border-white/10">
            <div className="flex items-center gap-2 mb-3 text-emerald-700 dark:text-emerald-300 font-bold text-sm">
              <Table className="w-4.5 h-4.5" />
              <span>{language === 'en' ? 'Column Titles' : 'تسميات الأعمدة'} ({Object.keys(tpl.columnTitles || {}).length})</span>
            </div>
            {tpl.columnTitles && Object.keys(tpl.columnTitles).length > 0 ? (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {Object.entries(tpl.columnTitles).slice(0, 8).map(([key, title], idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs p-1.5 rounded-lg bg-white/60 dark:bg-slate-900/60 border border-slate-200/40 dark:border-white/5">
                    <span className="font-mono text-[11px] text-slate-500">{key}</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[140px]">{String(title)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                {language === 'en' ? 'Default column titles' : 'التسميات الافتراضية مطبقة'}
              </p>
            )}
          </div>

          {/* Analytics Layout */}
          <div className="glass-subtle rounded-2xl p-5 border border-slate-200/60 dark:border-white/10">
            <div className="flex items-center gap-2 mb-3 text-indigo-700 dark:text-indigo-300 font-bold text-sm">
              <BarChart3 className="w-4.5 h-4.5" />
              <span>{language === 'en' ? 'Analytics Layout' : 'تنسيق التحليلات'}</span>
            </div>
            {tpl.analyticsLayout?.panels && tpl.analyticsLayout.panels.length > 0 ? (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {tpl.analyticsLayout.panels.map((panel: any, idx: number) => (
                  <div key={idx} className="text-xs p-2 rounded-xl bg-white/60 dark:bg-slate-900/60 border border-slate-200/40 dark:border-white/5 flex items-center justify-between">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{panel.title || panel.id}</span>
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">مفعل</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                {language === 'en' ? 'Standard analytics panels' : 'لوحات التحليلات القياسية'}
              </p>
            )}
          </div>
        </div>

        {/* Footer info */}
        <div className="mt-8 pt-4 border-t border-slate-200/60 dark:border-white/10 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{language === 'en' ? 'Template is successfully applied to program workspace' : 'تم تفعيل هذا القالب بنجاح وضبط إعدادات البرنامج بناءً عليه دون المساس بالسجلات'}</span>
          </div>
          <span className="font-mono">ID: {tpl.id}</span>
        </div>
      </div>
    </div>
  );
};
