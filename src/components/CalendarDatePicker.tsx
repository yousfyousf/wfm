import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  ARABIC_MONTH_NAMES,
  ARABIC_WEEKDAYS_SHORT,
  buildCalendarMonthGrid,
  getTodayDDMMYYYY,
  parseDateDDMMYYYY,
} from '../utils/reportLogic';

interface CalendarDatePickerProps {
  id: string;
  label: string;
  value: string;
  onChange: (nextDate: string) => void;
  showTodayButton?: boolean;
  placeholder?: string;
}

export const CalendarDatePicker: React.FC<CalendarDatePickerProps> = ({
  id,
  label,
  value,
  onChange,
  showTodayButton = false,
  placeholder = 'DD-MM-YYYY',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  const initialParsed = parseDateDDMMYYYY(value) || new Date();
  const [viewYear, setViewYear] = useState<number>(initialParsed.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialParsed.getMonth());

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  const handleToggleOpen = () => {
    if (!isOpen) {
      const parsed = parseDateDDMMYYYY(value) || new Date();
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
    setIsOpen((prev) => !prev);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const todayStr = getTodayDDMMYYYY();
  const cells = useMemo(
    () => buildCalendarMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          dir="ltr"
          maxLength={10}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
          placeholder={placeholder}
        />
        <button
          type="button"
          data-testid={`${id}-calendar-btn`}
          aria-label={`فتح تقويم ${label}`}
          aria-expanded={isOpen}
          onClick={handleToggleOpen}
          className="inline-flex items-center justify-center shrink-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          title="اختيار اليوم من التقويم"
        >
          <CalendarDays className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
        </button>
        {showTodayButton && (
          <button
            type="button"
            onClick={() => {
              onChange(todayStr);
              setIsOpen(false);
            }}
            className="inline-flex items-center shrink-0 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            title="تعيين تاريخ اليوم"
          >
            اليوم
          </button>
        )}
      </div>

      {isOpen && (
        <div
          role="dialog"
          aria-label={`تقويم ${label}`}
          data-testid={`${id}-calendar-popover`}
          className="absolute right-0 top-full mt-2 z-40 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <button
              type="button"
              aria-label="الشهر السابق"
              onClick={handlePrevMonth}
              className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
              {ARABIC_MONTH_NAMES[viewMonth]}{' '}
              <span className="font-mono-num">{viewYear}</span>
            </div>

            <button
              type="button"
              aria-label="الشهر التالي"
              onClick={handleNextMonth}
              className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            {ARABIC_WEEKDAYS_SHORT.map((dayName) => (
              <div key={dayName} className="py-1">
                {dayName}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {cells.map((cell) => {
              const isSelected = cell.dateStr === value.trim();
              const isToday = cell.dateStr === todayStr;
              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  data-date={cell.dateStr}
                  onClick={() => {
                    onChange(cell.dateStr);
                    setIsOpen(false);
                  }}
                  className={`font-mono-num h-8 rounded-md text-xs transition-colors ${
                    isSelected
                      ? 'bg-[#1E3A5F] text-white font-bold'
                      : cell.inCurrentMonth
                      ? 'text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                      : 'text-slate-400 dark:text-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  } ${
                    isToday && !isSelected
                      ? 'ring-1 ring-[#1E3A5F] dark:ring-sky-400 font-semibold'
                      : ''
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
            <button
              type="button"
              onClick={() => {
                onChange(todayStr);
                setIsOpen(false);
              }}
              className="font-semibold text-[#1E3A5F] dark:text-sky-400 hover:underline"
            >
              اختيار اليوم ({todayStr})
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
