import React, { useState, useEffect } from 'react';
import { PublicSharedTemplate } from '../utils/templatesClient';
import { useLanguage } from '../utils/i18n';
import { Sparkles, CheckCircle2, Layers, Table, BarChart3, Trash2, Plus, FileSpreadsheet, Camera, Search } from 'lucide-react';
import { ReportRecord, CustomColumn } from '../utils/reportLogic';
import { loadOperatorProfile } from '../utils/operatorProfile';
import { sendTelemetryAction } from '../utils/telemetrySync';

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
  const isEn = language === 'en';
  const tpl = templateTab.template;

  // Independent storage key for this template's reports & custom columns
  const storageKey = `balaghat_tpl_workspace_${templateTab.id}`;
  const [reports, setReports] = useState<ReportRecord[]>(() => {
    try {
      const raw = localStorage.getItem(`${storageKey}_reports`);
      if (raw) return JSON.parse(raw);
    } catch {}
    return [];
  });

  const [customCols] = useState<CustomColumn[]>(() => {
    try {
      const raw = localStorage.getItem(`${storageKey}_cols`);
      if (raw) return JSON.parse(raw);
      if (tpl.customColumns && tpl.customColumns.length > 0) {
        return tpl.customColumns.map(c => ({
          id: c.id,
          name: c.name,
          type: (c.type === 'number' || c.type === 'date' || c.type === 'time' || c.type === 'image') ? c.type : 'text'
        }));
      }
    } catch {}
    return [
      { id: 'contractor', name: tpl.columnTitles?.['المقاول'] || (isEn ? 'Contractor' : 'المقاول'), type: 'text' },
      { id: 'workOrder', name: tpl.columnTitles?.['أمر العمل \\ العملية'] || (isEn ? 'Work Order' : 'أمر العمل / العملية'), type: 'text' },
    ];
  });

  const [formOpen, setFormOpen] = useState(false);
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [contractorInput, setContractorInput] = useState('');
  const [workOrderInput, setWorkOrderInput] = useState('');
  const [issueInput, setIssueInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [imageAttachment, setImageAttachment] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(`${storageKey}_reports`, JSON.stringify(reports));
    } catch {}
  }, [reports, storageKey]);

  const handleAddReport = (e: React.FormEvent) => {
    e.preventDefault();
    const profile = loadOperatorProfile();
    const newRecord: ReportRecord = {
      id: `tpl-rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      contractor: contractorInput.trim() || (isEn ? 'Default Contractor' : 'المقاول العام'),
      reportType: tpl.name,
      location: tpl.name,
      workOrder: workOrderInput.trim() || `WO-${Math.floor(100 + Math.random() * 900)}`,
      operationDate: reportDate,
      operationStartTime: '08:00',
      whatsappReceivedTime: '08:15',
      assignmentDate: reportDate,
      assignmentTime: '08:30',
      reportIssue: issueInput.trim() || (isEn ? 'Regular monitoring report' : 'بلاغ مراقبة دورية'),
      assignmentDelayMinutes: 15,
      assignmentIssue: 'متابعة دورية',
      beforeImageDataUrl: imageAttachment || '',
      beforeImageName: imageAttachment ? 'photo.jpg' : '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: reportDate.slice(0, 7),
      operatorName: profile.name || 'مستخدم القالب',
      operatorPhone: profile.phone || '',
      createdAt: new Date().toISOString(),
    };

    const nextReports = [newRecord, ...reports];
    setReports(nextReports);
    setFormOpen(false);
    setContractorInput('');
    setWorkOrderInput('');
    setIssueInput('');
    setImageAttachment(null);

    // Sync activity to dashboard under name and phone immediately
    sendTelemetryAction({
      actionType: 'template_record_added',
      actionSummary: `إضافة سجل في قالب (${tpl.name}): ${newRecord.workOrder}`,
      workOrder: newRecord.workOrder,
      operatorName: profile.name || 'مستخدم القالب',
      operatorPhone: profile.phone || '',
    });
  };

  const filteredReports = reports.filter(r => 
    !searchQuery || 
    r.contractor.toLowerCase().includes(searchQuery.toLowerCase()) ||
    r.workOrder.toLowerCase().includes(searchQuery.toLowerCase()) ||
    r.reportIssue.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="max-w-[1400px] mx-auto px-4 py-6" dir={isRtl ? 'rtl' : 'ltr'}>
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
                  {tpl.category || 'مساحة عمل مستقلة'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {tpl.createdByName ? `منشئ القالب: ${tpl.createdByName}` : ''}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {tpl.name} — {isEn ? 'Workspace & Reports' : 'صفحة ومساحة العمل المستقلة'}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className="accent-btn px-4 py-2.5 rounded-xl text-white font-bold text-xs sm:text-sm shadow-md inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isEn ? 'Add New Record' : 'تسجيل بلاغ/بيان جديد'}</span>
            </button>
            <button
              type="button"
              onClick={onSwitchToWorkspace}
              className="px-4 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-300 font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
            >
              {isEn ? 'Back to Main Dashboard' : 'العودة للرئيسية'}
            </button>
            <button
              type="button"
              onClick={() => onRemoveTab(templateTab.id)}
              className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 hover:bg-rose-100 font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <Trash2 className="w-4 h-4" />
              <span>{isEn ? 'Close Tab' : 'إغلاق التبويب'}</span>
            </button>
          </div>
        </div>

        {/* Form Modal for adding submission records */}
        {formOpen && (
          <div className="my-6 p-5 rounded-2xl glass-subtle border border-sky-500/30 shadow-lg space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FileSpreadsheet className="w-4.5 h-4.5 text-sky-500" />
                <span>{isEn ? 'New Submission Form' : 'نموذج تسجيل بلاغ / بيانات العمليات الجديد'}</span>
              </h3>
              <button onClick={() => setFormOpen(false)} className="text-slate-400 hover:text-slate-700">
                إغلاق
              </button>
            </div>
            <form onSubmit={handleAddReport} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {isEn ? 'Date / Day' : 'التاريخ / اليوم'}
                </label>
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {tpl.columnTitles?.['المقاول'] || (isEn ? 'Contractor' : 'المقاول')}
                </label>
                <input
                  type="text"
                  value={contractorInput}
                  onChange={(e) => setContractorInput(e.target.value)}
                  placeholder={isEn ? 'Contractor name...' : 'اسم المقاول أو الجهة...'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {tpl.columnTitles?.['أمر العمل \\ العملية'] || (isEn ? 'Work Order' : 'أمر العمل / العملية')}
                </label>
                <input
                  type="text"
                  value={workOrderInput}
                  onChange={(e) => setWorkOrderInput(e.target.value)}
                  placeholder={isEn ? 'Work order #...' : 'رقم أمر العمل...'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {isEn ? 'Details / Issue' : 'التفاصيل / الملاحظة'}
                </label>
                <input
                  type="text"
                  value={issueInput}
                  onChange={(e) => setIssueInput(e.target.value)}
                  placeholder={isEn ? 'Details...' : 'اكتب التفاصيل أو الملاحظات هنا...'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  required
                />
              </div>
              <div className="sm:col-span-2 flex items-center gap-3">
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer text-xs bg-white dark:bg-slate-900">
                  <Camera className="w-4 h-4 text-sky-500" />
                  <span>{imageAttachment ? (isEn ? 'Image attached' : 'تم إرفاق الصورة') : (isEn ? 'Attach Photo' : 'إرفاق صورة توثيقية')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        const reader = new FileReader();
                        reader.onload = () => setImageAttachment(String(reader.result));
                        reader.readAsDataURL(file);
                      }
                    }}
                  />
                </label>
                {imageAttachment && (
                  <button type="button" onClick={() => setImageAttachment(null)} className="text-xs text-rose-500">
                    حذف الصورة
                  </button>
                )}
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="accent-btn px-5 py-2 rounded-xl text-xs font-bold text-white shadow"
                >
                  حفظ وتسجيل في القالب
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Search & Stats Bar */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isEn ? 'Search records in this template...' : 'بحث في سجلات وقوالب هذا القسم المستقل...'}
              className="w-full rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-slate-900/80 pr-10 pl-4 py-2 text-xs"
            />
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <span>إجمالي السجلات المسجلة:</span>
            <span className="px-2.5 py-1 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-300 font-mono font-bold">
              {reports.length}
            </span>
          </div>
        </div>

        {/* Data Table */}
        <div className="mt-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 overflow-hidden bg-white/60 dark:bg-slate-900/60 shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-right text-xs">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-slate-700">
                  <th className="p-3">#</th>
                  <th className="p-3">{isEn ? 'Date' : 'التاريخ'}</th>
                  <th className="p-3">{tpl.columnTitles?.['المقاول'] || (isEn ? 'Contractor' : 'المقاول')}</th>
                  <th className="p-3">{tpl.columnTitles?.['أمر العمل \\ العملية'] || (isEn ? 'Work Order' : 'أمر العمل')}</th>
                  <th className="p-3">{isEn ? 'Details' : 'التفاصيل'}</th>
                  <th className="p-3">{isEn ? 'Operator' : 'المُسجّل'}</th>
                  <th className="p-3 text-center">{isEn ? 'Actions' : 'الإجراءات'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                {filteredReports.length > 0 ? (
                  filteredReports.map((rec, idx) => (
                    <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="p-3 font-mono text-slate-500">{idx + 1}</td>
                      <td className="p-3 font-mono">{rec.operationDate}</td>
                      <td className="p-3 font-semibold text-slate-900 dark:text-white">{rec.contractor}</td>
                      <td className="p-3 font-mono text-sky-600 dark:text-sky-400">{rec.workOrder}</td>
                      <td className="p-3 text-slate-700 dark:text-slate-300">{rec.reportIssue}</td>
                      <td className="p-3 text-slate-500 text-[11px]">{rec.operatorName || 'مستخدم عام'}</td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => setReports(reports.filter(r => r.id !== rec.id))}
                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 hover:bg-rose-100"
                          title="حذف السجل"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500 italic">
                      {isEn ? 'No records registered yet. Click "Add New Record" above.' : 'لا توجد سجلات مسجلة في هذا القالب بعد. اضغط على "تسجيل بلاغ/بيان جديد" بالأعلى للبدء.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer info */}
        <div className="mt-8 pt-4 border-t border-slate-200/60 dark:border-white/10 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{isEn ? 'Independent template workspace active' : 'هذه مساحة عمل مستقلة تماماً ومزمنة لحظياً بالاسم ورقم الهاتف'}</span>
          </div>
          <span className="font-mono">ID: {tpl.id}</span>
        </div>
      </div>
    </div>
  );
};
