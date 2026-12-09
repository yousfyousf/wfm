import { useState, useEffect, useCallback } from 'react';
import { CURRENT_APP_VERSION } from './versionTracker';

export type SupportedLanguage = 'ar' | 'en';

export const LANGUAGE_STORAGE_KEY = 'balaghat_app_language_v2';
export const LANGUAGE_CHANGE_EVENT = 'balaghat:language-change';

const languageMemoryMap = new Map<string, SupportedLanguage>();

export function getStoredLanguage(): SupportedLanguage {
  if (typeof window === 'undefined') return 'ar';
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved === 'en' || saved === 'ar') {
      return saved;
    }
  } catch {
    // ignore
  }
  return languageMemoryMap.get(LANGUAGE_STORAGE_KEY) || 'ar';
}

export function setStoredLanguage(lang: SupportedLanguage): void {
  languageMemoryMap.set(LANGUAGE_STORAGE_KEY, lang);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // ignore
    }
    applyLanguageToDocument(lang);
    window.dispatchEvent(new CustomEvent(LANGUAGE_CHANGE_EVENT, { detail: { language: lang } }));
  }
}

export function applyLanguageToDocument(lang: SupportedLanguage): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

export const TRANSLATIONS = {
  ar: {
    // App Header & Branding
    appTitle: 'نظام متابعة البلاغات',
    appSubtitle: `الإصدار الثاني v${CURRENT_APP_VERSION} — إدارة البلاغات الميدانية وسرعة الإسناد`,
    tabWorkspace: 'لوحة البلاغات',
    tabAnalytics: 'التحليلات الشاملة',
    tabExcel: 'تنسيق Excel',
    tabProfile: 'الملف الشخصي',
    tabPosts: 'البوستات',
    tabChat: 'المحادثات',
    tabNotes: 'الملاحظات',
    communityLabel: 'المجتمع',
    soundOnLabel: 'صوت الإشعارات: مُفعّل',
    soundOffLabel: 'صوت الإشعارات: صامت',
    onlineStatus: 'متصل',
    onlineCompact: 'متصل',
    syncedStatus: 'متزامن',
    pendingSyncCompact: 'بانتظار المزامنة',
    offlineStatus: 'غير متصل (الوضع المحلي)',
    offlineCompact: 'محلي',
    syncingStatus: 'جاري المزامنة',
    retrySync: 'إعادة المزامنة',
    appearanceBtn: 'المظهر والألوان',
    notificationsAria: 'تنبيهات تأخر الإسناد',
    langSwitchBtn: 'English',
    langSwitchTitle: 'التبديل إلى الإنجليزية (Switch to English)',
    btnRegisterOperator: 'تسجيل المسؤول',
    btnDashboardLogin: 'تسجيل الدخول للداشبورد',
    btnOpenDashboard: 'فتح الداشبورد',
    btnLightMode: 'الوضع النهاري',
    btnDarkMode: 'الوضع الداكن',
    btnActivityLog: 'سجل النشاطات',
    btnSettings: 'الإعدادات والنسخ',
    btnAppLock: 'قفل البيانات',
    btnUpdates: 'تحديثات التطبيق',
    btnCustomizeExcelStyle: 'تنسيق الإكسيل / شكل الجدول',
    btnCustomizeProgram: 'اسم البرنامج والقوالب',
    customizeAnalytics: 'تخصيص التحليلات',
    resetLayout: 'استعادة الافتراضي',

    // Report Form
    formTitleNew: 'نموذج تسجيل بلاغ جديد',
    formTitleEdit: 'تعديل بيانات البلاغ المحدد',
    formSubtitle: 'الحقول المعلّمة بعلامة (*) إلزامية · رقم أمر العمل يُحفظ كنص لتفادي الصيغة العلمية',
    fieldWorkOrder: 'رقم أمر العمل *',
    fieldWorkOrderPlaceholder: 'مثال: WO-98234...',
    fieldContractor: 'المقاول المعني *',
    fieldReportType: 'نوع البلاغ *',
    fieldLocation: 'الموقع / العنوان *',
    fieldStartDate: 'تاريخ بدء البلاغ *',
    fieldStartTime: 'وقت بدء البلاغ *',
    fieldReceiptTime: 'وقت الاستلام في الواتساب *',
    fieldAssignDate: 'تاريخ الإسناد للمقاول *',
    fieldAssignTime: 'وقت الإسناد للمقاول *',
    fieldDelayMinutes: 'مدة الإسناد الحالية:',
    fieldReportIssue: 'تفاصيل مشكلة البلاغ',
    fieldDelayReason: 'سبب تأخير الإسناد (> 15 دقيقة)',
    fieldBeforePhoto: 'صورة ما قبل العمل',
    fieldAfterPhoto: 'صورة ما بعد الإنجاز',
    btnSubmit: 'حفظ وتسجيل البلاغ',
    btnUpdate: 'حفظ التعديلات',
    btnReset: 'إعادة تعيين النموذج',

    // Reports Table
    tableTitle: 'جدول معاينة البلاغات المسجلة',
    filterAll: 'الكل',
    filterToday: 'اليوم',
    filterDelayed: 'المتأخرة (> 15 د)',
    filterOnTime: 'في الوقت المحدد',
    searchPlaceholder: 'بحث برقم أمر العمل أو المقاول أو الموقع...',
    voiceSearchTitle: 'بحث صوتي',
    btnExportExcel: 'تصدير Excel (.xlsx)',
    btnExportPdf: 'تصدير PDF',
    btnWhatsApp: 'مشاركة عبر واتساب',
    btnImportExcel: 'استيراد Excel',
    btnBulkDelete: 'حذف المحدد',
    btnBulkExport: 'تصدير المحدد',
    colId: 'رقم',
    colWorkOrder: 'أمر العمل',
    colContractor: 'المقاول',
    colType: 'النوع',
    colLocation: 'الموقع',
    colDate: 'التاريخ',
    colTime: 'الوقت',
    colDelay: 'تأخير الإسناد',
    colStatus: 'الحالة',
    colActions: 'الإجراءات',

    // Assistant Specific
    assistantDefaultName: 'المساعد الذكي للبلاغات',
    assistantAriaOpen: 'فتح المساعد التفاعلي',
    assistantHeaderBadge: 'شخصية تفاعلية حية · إصدار v',
    assistantEditNameTitle: 'تخصيص اسم المساعد',
    assistantNameInputPlaceholder: 'اسم المساعد الجديد...',
    assistantSaveName: 'حفظ الاسم',
    assistantResetName: 'استعادة الاسم الافتراضي',
    assistantCancelEdit: 'إلغاء التعديل',
    assistantInputPlaceholder: 'اسأل عن أي ميزة، أو ابحث عن بلاغ، أو سير العمل...',
    assistantSendAria: 'إرسال الاستفسار',
    assistantDoItNow: 'أعملهالك الآن',
    assistantShowMeWhere: 'أوريها لك فين',
    assistantActionChooseTitle: 'اختر طريقة التنفيذ المناسبة:',
    assistantThinking: 'يفكر ويبحث...',
    assistantPointingToast: 'أشير لك إلى:',
    assistantActionSuccess: 'أبشر! تم تنفيذ وتفعيل',
    assistantActionSuccessSuffix: 'لك فوراً بنجاح! ✨',
    workflowTitle: 'مراحل سير العمل المتكامل:',
    speechBubbleGreeting: 'جاهز لمساعدتك! 🔥',
  },
  en: {
    // App Header & Branding
    appTitle: 'Work Order Reports System',
    appSubtitle: `Version 2 (v${CURRENT_APP_VERSION}) — Field Operations & Assignment Velocity Management`,
    tabWorkspace: 'Reports Board',
    tabAnalytics: 'Comprehensive Analytics',
    tabExcel: 'Excel Specification',
    tabProfile: 'Profile',
    tabPosts: 'Posts Feed',
    tabChat: 'Messages',
    tabNotes: 'Notes',
    communityLabel: 'Community',
    soundOnLabel: 'Notification Sound: On',
    soundOffLabel: 'Notification Sound: Muted',
    onlineStatus: 'Online',
    onlineCompact: 'Online',
    syncedStatus: 'Synced',
    pendingSyncCompact: 'Pending Sync',
    offlineStatus: 'Offline (Local Storage)',
    offlineCompact: 'Local',
    syncingStatus: 'Syncing',
    retrySync: 'Retry Sync',
    appearanceBtn: 'Appearance & Themes',
    notificationsAria: 'Assignment Delay Alerts',
    langSwitchBtn: 'العربية',
    langSwitchTitle: 'Switch to Arabic (التبديل إلى العربية)',
    btnRegisterOperator: 'Operator Profile',
    btnDashboardLogin: 'Dashboard Login',
    btnOpenDashboard: 'Open Dashboard',
    btnLightMode: 'Light Mode',
    btnDarkMode: 'Dark Mode',
    btnActivityLog: 'Activity Log',
    btnSettings: 'Settings & Backup',
    btnAppLock: 'Data Lock',
    btnUpdates: 'App Updates',
    btnCustomizeExcelStyle: 'Excel Format / Table Style',
    btnCustomizeProgram: 'Program Name & Templates',
    customizeAnalytics: 'Customize Analytics',
    resetLayout: 'Reset Default',

    // Report Form
    formTitleNew: 'Register New Field Report',
    formTitleEdit: 'Edit Selected Report Details',
    formSubtitle: 'Fields marked with (*) are required · Work Order saved as text to prevent scientific notation in Excel',
    fieldWorkOrder: 'Work Order # *',
    fieldWorkOrderPlaceholder: 'e.g. WO-98234...',
    fieldContractor: 'Contractor *',
    fieldReportType: 'Report Type *',
    fieldLocation: 'Location / Address *',
    fieldStartDate: 'Operation Start Date *',
    fieldStartTime: 'Operation Start Time *',
    fieldReceiptTime: 'WhatsApp Received Time *',
    fieldAssignDate: 'Contractor Assignment Date *',
    fieldAssignTime: 'Contractor Assignment Time *',
    fieldDelayMinutes: 'Assignment Velocity:',
    fieldReportIssue: 'Report Issue Details',
    fieldDelayReason: 'Delay Reason (> 15 mins)',
    fieldBeforePhoto: 'Before Work Photo',
    fieldAfterPhoto: 'After Completion Photo',
    btnSubmit: 'Save & Submit Report',
    btnUpdate: 'Save Changes',
    btnReset: 'Reset Form',

    // Reports Table
    tableTitle: 'Registered Field Reports Table',
    filterAll: 'All',
    filterToday: 'Today',
    filterDelayed: 'Delayed (> 15m)',
    filterOnTime: 'On Time',
    searchPlaceholder: 'Search by work order, contractor, or location...',
    voiceSearchTitle: 'Voice Search',
    btnExportExcel: 'Export Excel (.xlsx)',
    btnExportPdf: 'Export PDF',
    btnWhatsApp: 'Share on WhatsApp',
    btnImportExcel: 'Import Excel',
    btnBulkDelete: 'Delete Selected',
    btnBulkExport: 'Export Selected',
    colId: 'ID',
    colWorkOrder: 'Work Order',
    colContractor: 'Contractor',
    colType: 'Type',
    colLocation: 'Location',
    colDate: 'Date',
    colTime: 'Time',
    colDelay: 'Assignment Delay',
    colStatus: 'Status',
    colActions: 'Actions',

    // Assistant Specific
    assistantDefaultName: 'Smart Reports Assistant',
    assistantAriaOpen: 'Open Interactive Flame Assistant',
    assistantHeaderBadge: 'Living Animated Mascot · Release v',
    assistantEditNameTitle: 'Customize Assistant Name',
    assistantNameInputPlaceholder: 'New assistant name...',
    assistantSaveName: 'Save Name',
    assistantResetName: 'Reset to Default',
    assistantCancelEdit: 'Cancel',
    assistantInputPlaceholder: 'Ask about any feature, search reports, or system workflow...',
    assistantSendAria: 'Send Query',
    assistantDoItNow: 'Do it for me now',
    assistantShowMeWhere: 'Show me where it is',
    assistantActionChooseTitle: 'Choose how you want to proceed:',
    assistantThinking: 'is thinking and searching...',
    assistantPointingToast: 'Pointing you to:',
    assistantActionSuccess: 'Done! Executed and opened',
    assistantActionSuccessSuffix: 'for you right away! ✨',
    workflowTitle: 'Integrated System Workflow Stages:',
    speechBubbleGreeting: 'Ready to help! 🔥',
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.ar;

export function getTranslation(key: TranslationKey, lang: SupportedLanguage = 'ar'): string {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.ar;
  return dict[key] || TRANSLATIONS.ar[key] || key;
}

export function useLanguage() {
  const [language, setLanguageState] = useState<SupportedLanguage>(getStoredLanguage);

  useEffect(() => {
    const handleLangChange = (e: Event) => {
      const custom = e as CustomEvent<{ language: SupportedLanguage }>;
      if (custom.detail?.language) {
        setLanguageState(custom.detail.language);
      }
    };

    window.addEventListener(LANGUAGE_CHANGE_EVENT, handleLangChange);
    // Initial sync
    applyLanguageToDocument(language);

    return () => {
      window.removeEventListener(LANGUAGE_CHANGE_EVENT, handleLangChange);
    };
  }, [language]);

  const setLanguage = useCallback((newLang: SupportedLanguage) => {
    setLanguageState(newLang);
    setStoredLanguage(newLang);
  }, []);

  const toggleLanguage = useCallback(() => {
    const nextLang: SupportedLanguage = language === 'ar' ? 'en' : 'ar';
    setLanguage(nextLang);
  }, [language, setLanguage]);

  const t = useCallback(
    (key: TranslationKey): string => {
      return getTranslation(key, language);
    },
    [language]
  );

  return {
    language,
    setLanguage,
    toggleLanguage,
    t,
    isRtl: language === 'ar',
    dir: language === 'ar' ? 'rtl' : 'ltr',
  };
}
