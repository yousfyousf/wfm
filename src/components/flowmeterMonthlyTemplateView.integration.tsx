import React from 'react';
import { createRoot } from 'react-dom/client';
import { FlowmeterMonthlyTemplateView } from './FlowmeterMonthlyTemplateView';
import { flowmeterLegacyKey } from '../utils/flowmeterStorage';
import { getStoredLanguage, setStoredLanguage } from '../utils/i18n';

function isoDayOffset(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const today = isoDayOffset(0);
const yesterday = isoDayOffset(-1);
const olderDay = isoDayOffset(-2);
const monthKey = today.slice(0, 7);
const initialState = {
  data: {
    [monthKey]: {
      // The chronologically newer record has an older updatedAt: edit time is not reading order.
      'ارينبه المرتفعة': { [yesterday]: { before: 420, after: 500, updatedAt: 10 } },
      'العوشزيه المنخفضة': { [olderDay]: { before: 390, after: 420, updatedAt: 99_999 } },
      'الغزالة FS': { [yesterday]: { before: 100, after: 200, updatedAt: 20 } },
    },
  },
  photos: {},
};

localStorage.setItem(flowmeterLegacyKey('flowmeter-monthly-integration'), JSON.stringify(initialState));
setStoredLanguage('ar');
const languageToggle = document.createElement('button');
languageToggle.dataset.testid = 'flowmeter-language-toggle';
languageToggle.textContent = 'Toggle test language';
languageToggle.onclick = () => setStoredLanguage(getStoredLanguage() === 'ar' ? 'en' : 'ar');
document.body.prepend(languageToggle);

createRoot(document.getElementById('root')!).render(
  <FlowmeterMonthlyTemplateView templateTabId="flowmeter-monthly-integration" />
);
