import React from 'react';
import { EXCEL_COLUMNS } from '../utils/reportLogic';

export const ExcelSpecView: React.FC = () => {
  return (
    <section
      aria-labelledby="excel-spec-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
    >
      <div>
        <h2 id="excel-spec-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
          مواصفات ملف Excel المُصدّر والمرفوع (متابعة البلاغات.xlsx)
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          يتم إنشاء أوراق عمل منفصلة لكل شهر وسنة (مثال: 11-2026، 12-2026) باتجاه من اليمين لليسار مع AutoFilter وتنسيق احترافي.
        </p>
      </div>

      <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-lg">
        <table className="w-full text-xs text-center border-collapse">
          <thead>
            <tr className="bg-[#1E3A5F] text-white">
              <th className="px-3 py-2.5">العمود</th>
              <th className="px-3 py-2.5">اسم العمود في الإكسيل</th>
              <th className="px-3 py-2.5">النوع والتنسيق</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {EXCEL_COLUMNS.map((col, idx) => {
              const colLetter = String.fromCharCode(65 + idx);
              let spec = 'نص موسط مع حدود رفيعة وترويسة ملونة';
              if (idx === 0) spec = 'ترقيم تلقائي تسلسلي (1، 2، 3...)';
              if (idx === 4) spec = 'نص صريح (@) لحفظ 14 خانة دون صيغة علمية';
              if (idx === 11)
                spec = 'معادلة إكسيل ديناميكية تحسب الفرق بالدقائق لأقرب عدد صحيح';
              if (idx === 13 || idx === 14)
                spec = 'صورة عائمة فوق الخلية ومربوطة بها (TwoCellAnchor) متوافقة مع Excel 2010 و2012 و2019 و365';

              return (
                <tr key={col} className="even:bg-slate-50/60 dark:even:bg-slate-800/40">
                  <td className="px-3 py-2 font-mono-num font-bold text-[#1E3A5F] dark:text-sky-400">
                    {colLetter}
                  </td>
                  <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                    {col}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{spec}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
