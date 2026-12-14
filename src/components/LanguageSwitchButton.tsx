import React from 'react';
import { Languages } from 'lucide-react';
import { useLanguage } from '../utils/i18n';

interface LanguageSwitchButtonProps {
  className?: string;
  testId?: string;
}

export const LanguageSwitchButton: React.FC<LanguageSwitchButtonProps> = ({
  className = '',
  testId = 'header-language-toggle-btn',
}) => {
  const { language, toggleLanguage, t } = useLanguage();

  return (
    <button
      type="button"
      data-testid={testId}
      data-action="language-switch"
      onClick={toggleLanguage}
      aria-label={t('langSwitchTitle')}
      title={t('langSwitchTitle')}
      className={`glass-subtle inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 min-h-[40px] text-xs font-semibold text-slate-800 dark:text-slate-100 hover:opacity-95 transition-all cursor-pointer whitespace-nowrap shrink-0 ${className}`}
    >
      <Languages className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
      <span className="font-bold tracking-wide">
        {language === 'ar' ? 'EN' : 'عربي'}
      </span>
    </button>
  );
};
