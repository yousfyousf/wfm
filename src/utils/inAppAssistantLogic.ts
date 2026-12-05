import { ReportRecord } from './reportLogic';
import { SupportedLanguage } from './i18n';

export interface AssistantServiceAction {
  actionKey:
    | 'new_report'
    | 'export_excel'
    | 'export_pdf'
    | 'change_theme'
    | 'check_updates'
    | 'search_table'
    | 'view_analytics'
    | 'system_workflow'
    | 'manage_users'
    | 'history_table';
  actionTitle: string;
  doItLabel: string;
  showMeLabel: string;
  targetSelector: string;
  targetName: string;
  actionPrompt: string;
}

export interface WorkflowStep {
  number: number;
  title: string;
  description: string;
  badge?: string;
}

export interface AssistantMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  reportCards?: ReportRecord[];
  suggestionChips?: string[];
  serviceAction?: AssistantServiceAction;
  workflowDiagram?: WorkflowStep[];
}

export interface AssistantContext {
  reports: ReportRecord[];
  isOwner: boolean;
  currentVersion: string;
  assistantName?: string;
  language?: SupportedLanguage;
}

export interface AssistantIntentResult {
  text: string;
  reportCards?: ReportRecord[];
  suggestionChips?: string[];
  serviceAction?: AssistantServiceAction;
  workflowDiagram?: WorkflowStep[];
}

export function formatReportSummary(rep: ReportRecord, lang: SupportedLanguage = 'ar'): string {
  const isDelayed = (rep.assignmentDelayMinutes || 0) > 15;

  if (lang === 'en') {
    const statusStr = isDelayed
      ? `Delayed (${rep.assignmentDelayMinutes} mins)`
      : 'Completed on time';

    return `• Report ID: ${rep.id}
• Work Order: ${rep.workOrder || '—'}
• Contractor: ${rep.contractor || '—'}
• Status: ${statusStr}
• Date: ${rep.assignmentDate || rep.operationDate || '—'} ${rep.assignmentTime || rep.operationStartTime || ''}
• Location: ${rep.location || '—'}
• Issue Details: ${rep.reportIssue || '—'}${rep.assignmentIssue ? `\n• Delay Reason: ${rep.assignmentIssue}` : ''}`;
  }

  const statusStr = isDelayed
    ? `متأخر (${rep.assignmentDelayMinutes} دقيقة)`
    : 'مكتمل في الوقت المحدد';

  return `• رقم البلاغ: ${rep.id}
• أمر العمل: ${rep.workOrder || '—'}
• المقاول: ${rep.contractor || '—'}
• الحالة: ${statusStr}
• التاريخ: ${rep.assignmentDate || rep.operationDate || '—'} ${rep.assignmentTime || rep.operationStartTime || ''}
• الموقع: ${rep.location || '—'}
• تفاصيل البلاغ: ${rep.reportIssue || '—'}${rep.assignmentIssue ? `\n• سبب التأخير/الملاحظة: ${rep.assignmentIssue}` : ''}`;
}

export const SYSTEM_WORKFLOW_STEPS_AR: WorkflowStep[] = [
  {
    number: 1,
    title: 'تسجيل البلاغ الميداني',
    description: 'إدخال رقم أمر العمل، المقاول، تاريخ ووقت البدء والاستلام مع صور ما قبل وما بعد العمل.',
    badge: 'المدخلات',
  },
  {
    number: 2,
    title: 'احتساب سرعة الإسناد الذكي',
    description: 'حساب الفارق الزمني تلقائياً بالدقائق. إذا زاد عن 15 دقيقة يُصنف كمتأخر ويلزم المشغل بإدخال سبب التأخير.',
    badge: 'المعيار > 15 د',
  },
  {
    number: 3,
    title: 'التخزين المحلي والمزامنة',
    description: 'حفظ فوري في التخزين المحلي للعمل بدون إنترنت، مع إمكانية المزامنة السحابية وتصدير تقارير Excel و PDF.',
    badge: 'الأمان والاستقرار',
  },
  {
    number: 4,
    title: 'لوحة المالك والرقابة المركزية',
    description: 'متابعة إحصائيات الإسناد والتأخير، إدارة وحظر المستخدمين، وخيارات الحذف من اللوحة أو من جهاز المستخدم.',
    badge: 'التحكم المركزي',
  },
];

export const SYSTEM_WORKFLOW_STEPS_EN: WorkflowStep[] = [
  {
    number: 1,
    title: 'Field Report Registration',
    description: 'Enter work order #, assigned contractor, operation start and receipt timestamps with before/after photos.',
    badge: 'Inputs',
  },
  {
    number: 2,
    title: 'Smart Velocity Calculation',
    description: 'Automatic time delta in minutes. Over 15 minutes is flagged as delayed, requiring a justification reason.',
    badge: 'Benchmark > 15m',
  },
  {
    number: 3,
    title: 'Local Storage & Cloud Sync',
    description: 'Instant offline local persistence, seamless background cloud sync, and multi-month Excel/PDF export.',
    badge: 'Reliability',
  },
  {
    number: 4,
    title: 'Owner Central Governance',
    description: 'Monitor contractor performance, ban/unban field operators, and choose flexible local or user-wide deletion.',
    badge: 'Central Control',
  },
];

interface KnowledgeBaseItem {
  keywords: string[];
  titleAr: string;
  titleEn: string;
  answerAr: string;
  answerEn: string;
  isOwnerOnly?: boolean;
  actionKey?: AssistantServiceAction['actionKey'];
  actionTitleAr?: string;
  actionTitleEn?: string;
  targetSelector?: string;
  targetNameAr?: string;
  targetNameEn?: string;
  promptAr?: string;
  promptEn?: string;
  chipsAr?: string[];
  chipsEn?: string[];
}

export const FEATURE_KNOWLEDGE_BASE: KnowledgeBaseItem[] = [
  {
    keywords: ['إضافة بلاغ', 'بلاغ جديد', 'تسجيل بلاغ', 'تسجيل', 'إدخال بلاغ', 'new report', 'add report', 'create report', 'order'],
    titleAr: 'تسجيل بلاغ جديد',
    titleEn: 'Register New Report',
    answerAr: 'يمكنك تسجيل بلاغ جديد عبر نموذج الإدخال السريع. يقوم النظام بحساب وقت الإسناد فورياً، وإذا تجاوز 15 دقيقة يطلب سبب التأخير لضمان الشفافية.',
    answerEn: 'You can register a new report via the quick entry form. Assignment duration is calculated automatically, prompting for a delay reason if it exceeds 15 minutes.',
    actionKey: 'new_report',
    actionTitleAr: 'إضافة بلاغ جديد',
    actionTitleEn: 'Register New Report',
    targetSelector: '[data-action="new-report"]',
    targetNameAr: 'زر إضافة بلاغ / نموذج الإدخال السريع',
    targetNameEn: 'New Report Button / Quick Entry Form',
    promptAr: 'تحب **أعملهالك الآن** وأفتح لك نموذج إضافة البلاغ مباشرة، ولا **أوريها لك فين** على الشاشة والزرار بتاعها؟',
    promptEn: 'Would you like me to **do it now** and open the new report form directly, or **show you where it is** on the screen?',
    chipsAr: ['أعملهالك الآن', 'أوريها لك فين', 'كيف يحسب التأخير؟'],
    chipsEn: ['Do it for me now', 'Show me where it is', 'How is delay calculated?'],
  },
  {
    keywords: ['تصدير', 'اكسيل', 'excel', 'csv', 'اكسل', 'شيت', 'ملف اكسل', 'export excel', 'spreadsheet'],
    titleAr: 'تصدير التقارير إلى Excel',
    titleEn: 'Export Reports to Excel',
    answerAr: 'يمكنك تصدير تقارير Excel متقدمة ومقسمة حسب الشهور أو تقرير شامل لجميع السجلات، بالإضافة لدعم التصدير الفردي للبلاغ.',
    answerEn: 'You can export advanced multi-sheet Excel reports partitioned by month or a consolidated master sheet, with single report export support.',
    actionKey: 'export_excel',
    actionTitleAr: 'تصدير ملف Excel',
    actionTitleEn: 'Export Excel File',
    targetSelector: '[data-action="export-excel"]',
    targetNameAr: 'زر تصدير Excel في شريط العمليات',
    targetNameEn: 'Excel Export Button in the Toolbar',
    promptAr: 'تحب **أعملهالك الآن** وأبدأ تصدير ملف الـ Excel مباشرة، ولا **أوريها لك فين** على الشاشة والزرار بتاعه؟',
    promptEn: 'Would you like me to **do it now** and start the Excel export directly, or **show you where it is** on the screen?',
    chipsAr: ['أعملهالك الآن', 'أوريها لك فين', 'طباعة تقرير PDF'],
    chipsEn: ['Do it for me now', 'Show me where it is', 'Print PDF Report'],
  },
  {
    keywords: ['pdf', 'بي دي اف', 'طباعة', 'تقرير pdf', 'طباعه', 'print', 'export pdf'],
    titleAr: 'تصدير وطباعة تقرير PDF',
    titleEn: 'Print & Export PDF Report',
    answerAr: 'يوفر النظام نافذة معاينة وطباعة تقارير PDF احترافية مع فلترة مخصصة للشهر ونطاق التاريخ والتصميم الزجاجي المعتمد.',
    answerEn: 'The system provides a professional PDF print and preview modal with custom month and date range filtering.',
    actionKey: 'export_pdf',
    actionTitleAr: 'طباعة تقرير PDF',
    actionTitleEn: 'Print PDF Report',
    targetSelector: '[data-action="export-pdf"]',
    targetNameAr: 'زر طباعة / تصدير PDF',
    targetNameEn: 'Print / Export PDF Button',
    promptAr: 'تحب **أعملهالك الآن** وأفتح لك نافذة تجهيز وطباعة تقرير الـ PDF، ولا **أوريها لك فين** على الشاشة والزرار بتاعها؟',
    promptEn: 'Would you like me to **do it now** and open the PDF preview window, or **show you where it is** on the screen?',
    chipsAr: ['أعملهالك الآن', 'أوريها لك فين', 'تصدير Excel'],
    chipsEn: ['Do it for me now', 'Show me where it is', 'Export Excel'],
  },
  {
    keywords: ['سمات', 'ألوان', 'الثيم', 'المظهر', 'ثيم', 'appearance', 'theme', 'dark', 'light', 'colors', 'ظلام', 'داكن', 'فاتح'],
    titleAr: 'تخصيص المظهر والثيمات',
    titleEn: 'Appearance & Themes',
    answerAr: 'يمكنك التبديل بين الثيم الزجاجي الداكن والفاتح والأزرق الملكي والزمردي، مع التحكم في لون التمييز وأيقونة الشعار وتأثير الزجاج.',
    answerEn: 'You can switch between Dark Glass, Light Glass, Royal Blue, and Emerald themes, customizing accent colors and glass intensity.',
    actionKey: 'change_theme',
    actionTitleAr: 'تغيير المظهر والثيم',
    actionTitleEn: 'Change Theme & Appearance',
    targetSelector: '[data-action="theme-settings"]',
    targetNameAr: 'زر إعدادات المظهر في أعلى الشاشة',
    targetNameEn: 'Appearance Settings Button in the Top Bar',
    promptAr: 'تحب **أعملهالك الآن** وأفتح لك إعدادات المظهر والألوان، ولا **أوريها لك فين** على الشاشة والزرار بتاعها؟',
    promptEn: 'Would you like me to **do it now** and open the appearance panel, or **show you where it is** on the screen?',
    chipsAr: ['أعملهالك الآن', 'أوريها لك فين', 'ما هي السمات المتاحة؟'],
    chipsEn: ['Do it for me now', 'Show me where it is', 'Available Themes'],
  },
  {
    keywords: ['تحديث', 'إصدار', 'نسخة', 'update', 'github', 'v2.0.0', 'version', 'check update'],
    titleAr: 'فحص التحديثات والإصدار',
    titleEn: 'Check for Updates & Release',
    answerAr: 'البرنامج يعمل بالإصدار الثاني (v2.0.0). يمكنك فحص توفر إصدارات جديدة مع دعم التثبيت المباشر على ويندوز وأندرويد وإمكانية تخطي أي إصدار.',
    answerEn: 'Running Version 2 (v2.0.0). Check for newer GitHub releases with direct downloads for Windows and Android, and the ability to skip versions.',
    actionKey: 'check_updates',
    actionTitleAr: 'فحص التحديثات',
    actionTitleEn: 'Check for Updates',
    targetSelector: '[data-action="update-modal"]',
    targetNameAr: 'زر فحص التحديثات في القائمة العلوية',
    targetNameEn: 'Check Updates Button in Top Bar',
    promptAr: 'تحب **أعملهالك الآن** وأفتح لك نافذة فحص التحديثات، ولا **أوريها لك فين** على الشاشة والزرار بتاعها؟',
    promptEn: 'Would you like me to **do it now** and check for updates, or **show you where it is** on the screen?',
    chipsAr: ['أعملهالك الآن', 'أوريها لك فين', 'كيف أتخطي إصداراً؟'],
    chipsEn: ['Do it for me now', 'Show me where it is', 'How to skip a version?'],
  },
  {
    keywords: ['بحث في الجدول', 'فلتر', 'تصفية', 'ابحث', 'بحث السجل', 'search', 'filter', 'query'],
    titleAr: 'البحث وتصفية السجل',
    titleEn: 'Search & Table Filtering',
    answerAr: 'يمكنك كتابة رقم البلاغ أو اسم المقاول أو أمر العمل للبحث الفوري، أو تصفية الحالات (متأخر/في الوقت) وتحديد نطاق التاريخ.',
    answerEn: 'Search instantly by work order, contractor name, or location, with quick filters for delayed reports and date ranges.',
    actionKey: 'search_table',
    actionTitleAr: 'البحث في السجل',
    actionTitleEn: 'Search Reports Table',
    targetSelector: '[data-action="search-input"]',
    targetNameAr: 'حقل البحث السريع في جدول السجل',
    targetNameEn: 'Quick Search Input in Reports Table',
    promptAr: 'تحب **أعملهالك الآن** وأركز لك المؤشر داخل حقل البحث، ولا **أوريها لك فين** على الشاشة؟',
    promptEn: 'Would you like me to **do it now** and focus the search input, or **show you where it is** on the screen?',
    chipsAr: ['أعملهالك الآن', 'أوريها لك فين', 'عرض البلاغات المتأخرة'],
    chipsEn: ['Do it for me now', 'Show me where it is', 'Show delayed reports'],
  },
  {
    keywords: ['تحديد متعدد', 'تحديد', 'bulk', 'multi-select', 'select all', 'multiple'],
    titleAr: 'التحديد المتعدد والعمليات الجماعية',
    titleEn: 'Multi-Select & Bulk Actions',
    answerAr: 'يتيح لك التحديد المتعدد عبر مربعات الاختيار في الجدول تحديد مجموعة بلاغات دفعة واحدة لتصديرها أو حذفها بنقرة واحدة.',
    answerEn: 'Multi-select checkboxes allow you to batch-select multiple reports to export or delete them together in one click.',
    actionKey: 'history_table',
    actionTitleAr: 'الانتقال لجدول البلاغات',
    actionTitleEn: 'Go to Reports Table',
    targetSelector: '[data-action="reports-table"]',
    targetNameAr: 'مربعات الاختيار وجدول السجل',
    targetNameEn: 'Checkboxes & Reports Table',
    promptAr: 'تحب **أعملهالك الآن** وأنقلك لجدول البلاغات، ولا **أوريها لك فين** على الشاشة؟',
    promptEn: 'Would you like me to **do it now** and scroll to the reports table, or **show you where it is** on the screen?',
    chipsAr: ['أعملهالك الآن', 'أوريها لك فين', 'كيف أحذف عدة بلاغات؟'],
    chipsEn: ['Do it for me now', 'Show me where it is', 'Bulk delete reports'],
  },
  // Owner Dashboard specific items
  {
    keywords: ['حظر', 'فك حظر', 'مستخدم محظور', 'ban', 'block', 'unban', 'المستخدمين', 'operators', 'users'],
    titleAr: 'حظر وفك حظر المستخدمين',
    titleEn: 'Ban & Unban Operators',
    answerAr: 'من لوحة تحكم المالك، يمكنك حظر أي مشغل ميداني بنقرة واحدة لمنعه فوراً من تسجيل الدخول أو إرسال المزامنة، وتظهر له شاشة قفل الحظر حتى فك الحظر.',
    answerEn: 'From the Owner Dashboard, you can ban any field operator in one click to revoke login and sync access, displaying a locked screen until unbanned.',
    isOwnerOnly: true,
    actionKey: 'manage_users',
    actionTitleAr: 'إدارة المستخدمين والحظر',
    actionTitleEn: 'Manage Users & Banning',
    targetSelector: '[data-action="users-management"]',
    targetNameAr: 'تبويب المستخدمين في لوحة تحكم المالك',
    targetNameEn: 'Users Tab in Owner Dashboard',
    promptAr: 'تحب **أعملهالك الآن** وأفتح لك تبويب إدارة المستخدمين والحظر، ولا **أوريها لك فين** في اللوحة؟',
    promptEn: 'Would you like me to **do it now** and open the user management tab, or **show you where it is** in the dashboard?',
    chipsAr: ['أعملهالك الآن', 'أوريها لك فين', 'طريقتا الحذف'],
    chipsEn: ['Do it for me now', 'Show me where it is', 'Deletion modes'],
  },
  {
    keywords: ['حذف', 'مسح', 'delete', 'dashboard_only', 'dashboard_and_user', 'من عندي فقط', 'من عندي ومن عند المستخدم'],
    titleAr: 'طريقتان للحذف في لوحة التحكم',
    titleEn: 'Two Deletion Modes in Dashboard',
    answerAr: 'يوفر النظام طريقتين للحذف في لوحة المالك:\n1. من عندي فقط (dashboard_only): يحذف البلاغ من اللوحة المركزية فقط دون المساس بجهاز المستخدم.\n2. من عندي ومن عند المستخدم (dashboard_and_user): يحذف البلاغ من اللوحة المركزية مع إرسال أمر فوري لحذفه نهائياً من جهاز المستخدم.',
    answerEn: 'The Owner Dashboard offers two deletion modes:\n1. Dashboard Only (dashboard_only): Removes report from central dashboard only.\n2. Dashboard & User (dashboard_and_user): Removes report from dashboard and pushes an immediate command to delete it permanently from the user device.',
    isOwnerOnly: true,
    chipsAr: ['كيف أحذف بلاغاً من جهاز المستخدم؟', 'حظر مستخدم'],
    chipsEn: ['Delete from user device', 'Ban user'],
  },
];

export function processAssistantQuery(
  queryRaw: string,
  context: AssistantContext
): AssistantIntentResult {
  const query = queryRaw.trim().toLowerCase();
  const lang: SupportedLanguage = context.language || 'ar';
  const aName = context.assistantName || (lang === 'en' ? 'Smart Reports Assistant' : 'المساعد الذكي');

  // Empty query -> Welcome
  if (!query) {
    if (lang === 'en') {
      const welcomeChips = context.isOwner
        ? [
            'System Workflow Diagram',
            'Two deletion modes',
            'How to ban a user?',
            'Export Excel report',
          ]
        : [
            'System Workflow Diagram',
            'How to add a new report?',
            'Export Excel report',
            'Change theme & appearance',
          ];

      return {
        text: `Welcome! I am ${aName}, your integrated companion in the Work Order Reports System. How can I help you today? You can query a report, ask about any feature, or view the system workflow.`,
        suggestionChips: welcomeChips,
      };
    }

    const welcomeChips = context.isOwner
      ? [
          'طريقة عمل النظام',
          'ما هي طريقتا الحذف؟',
          'كيف أحظر مستخدماً؟',
          'كيف أصدّر ملف Excel؟',
        ]
      : [
          'طريقة عمل النظام',
          'كيف أضيف بلاغاً جديداً؟',
          'كيف أصدّر ملف Excel؟',
          'كيف أغير مظهر التطبيق؟',
        ];

    return {
      text: `أهلاً بك! أنا ${aName} المدمج في نظام متابعة البلاغات. كيف يمكنني خدمتك اليوم؟ يمكنك سؤالي عن أماكن ومميزات النظام، أو البحث عن بلاغ برقم أو مقاول.`,
      suggestionChips: welcomeChips,
    };
  }

  // Check System Architecture / Workflow Diagram request
  if (
    query.includes('طريقة عمل النظام') ||
    query.includes('مخطط النظام') ||
    query.includes('كيف يعمل النظام') ||
    query.includes('سير العمل') ||
    query.includes('workflow') ||
    query.includes('architecture') ||
    query.includes('system diagram') ||
    query.includes('how it works')
  ) {
    if (lang === 'en') {
      return {
        text: `**System Architecture & Workflow Diagram (v2.0.0):**\nHere are the 4 integrated stages ensuring velocity, accuracy, and compliance:`,
        workflowDiagram: SYSTEM_WORKFLOW_STEPS_EN,
        suggestionChips: ['How is delay calculated?', 'Register new report', 'Export Excel report'],
      };
    }

    return {
      text: `**مخطط وسير عمل نظام متابعة البلاغات v2:**\nإليك المراحل الأربع المتكاملة التي يعمل بها النظام لضمان دقة وسرعة إدارة البلاغات الميدانية:`,
      workflowDiagram: SYSTEM_WORKFLOW_STEPS_AR,
      suggestionChips: ['كيف يحسب وقت التأخير؟', 'كيف أضيف بلاغاً جديداً؟', 'تصدير تقرير Excel'],
    };
  }

  // Handle Owner-Only features requested from non-owner workstation
  const isAskingAboutOwnerFeatures =
    query.includes('حظر') ||
    query.includes('ban') ||
    query.includes('block') ||
    query.includes('من عندي ومن عند المستخدم') ||
    query.includes('dashboard_only') ||
    query.includes('dashboard_and_user');

  if (isAskingAboutOwnerFeatures && !context.isOwner) {
    if (lang === 'en') {
      return {
        text: `⚠️ This capability is reserved exclusively for the **Owner Dashboard** and is not available in the field operator workstation.\n\nIn your current interface, you can register reports, search records, and export reports.`,
        suggestionChips: [
          'System Workflow Diagram',
          'Register new report',
          'Export Excel file',
          'Search reports',
        ],
      };
    }

    return {
      text: `⚠️ هذه الميزة مخصصة حصرياً لـ **لوحة تحكم المالك المركزية (Dashboard)** وليست متوفرة داخل واجهة المشغل الميداني.\n\nداخل واجهتك الحالية، يمكنك تسجيل البلاغات، البحث في السجل، ومتابعة حالات التأخير وتصدير التقارير.`,
      suggestionChips: [
        'طريقة عمل النظام',
        'كيف أضيف بلاغاً جديداً؟',
        'تصدير تقارير Excel',
        'البحث عن بلاغ',
      ],
    };
  }

  // Check Knowledge Base
  for (const kb of FEATURE_KNOWLEDGE_BASE) {
    if (kb.isOwnerOnly && !context.isOwner) {
      continue;
    }

    if (kb.keywords.some((kw) => query.includes(kw))) {
      const title = lang === 'en' ? kb.titleEn : kb.titleAr;
      const answer = lang === 'en' ? kb.answerEn : kb.answerAr;
      let promptText = `**${title}**\n\n${answer}`;

      let serviceAction: AssistantServiceAction | undefined;
      if (kb.actionKey) {
        serviceAction = {
          actionKey: kb.actionKey,
          actionTitle: lang === 'en' ? kb.actionTitleEn! : kb.actionTitleAr!,
          doItLabel: lang === 'en' ? 'Do it for me now' : 'أعملهالك الآن',
          showMeLabel: lang === 'en' ? 'Show me where it is' : 'أوريها لك فين',
          targetSelector: kb.targetSelector || '',
          targetName: lang === 'en' ? kb.targetNameEn! : kb.targetNameAr!,
          actionPrompt: lang === 'en' ? kb.promptEn! : kb.promptAr!,
        };
        promptText += `\n\n${serviceAction.actionPrompt}`;
      }

      return {
        text: promptText,
        serviceAction,
        suggestionChips: lang === 'en' ? kb.chipsEn : kb.chipsAr,
      };
    }
  }

  // Check Report Search (by ID, work order, contractor, location, issues)
  const cleanTerm = query
    .replace(/بحث عن بلاغ|بلاغ رقم|رقم البلاغ|بلاغ|أمر عمل|المقاول|تقرير رقم|search report|report #|report id|wo #/gi, '')
    .trim();

  const searchKeyword = cleanTerm.length >= 2 ? cleanTerm : query;

  const matchedReports = context.reports.filter((r) => {
    const idMatch = String(r.id || '').toLowerCase().includes(searchKeyword);
    const woMatch = String(r.workOrder || '').toLowerCase().includes(searchKeyword);
    const contractorMatch = String(r.contractor || '').toLowerCase().includes(searchKeyword);
    const issueMatch =
      String(r.reportIssue || '').toLowerCase().includes(searchKeyword) ||
      String(r.assignmentIssue || '').toLowerCase().includes(searchKeyword);
    const locMatch = String(r.location || '').toLowerCase().includes(searchKeyword);
    const typeMatch = String(r.reportType || '').toLowerCase().includes(searchKeyword);
    return idMatch || woMatch || contractorMatch || issueMatch || locMatch || typeMatch;
  });

  if (matchedReports.length === 1) {
    const rep = matchedReports[0];
    if (lang === 'en') {
      return {
        text: `Found matching report for "${queryRaw}":\n${formatReportSummary(rep, 'en')}`,
        reportCards: [rep],
        suggestionChips: ['Open Report Details', 'Search another report', 'Export this report'],
      };
    }

    return {
      text: `وجدت بلاغاً مطابقاً لـ "${queryRaw}":\n${formatReportSummary(rep, 'ar')}`,
      reportCards: [rep],
      suggestionChips: ['فتح تفاصيل البلاغ', 'بحث عن بلاغ آخر', 'تصدير هذا البلاغ'],
    };
  } else if (matchedReports.length > 1) {
    const topMatches = matchedReports.slice(0, 5);
    if (lang === 'en') {
      return {
        text: `Found ${matchedReports.length} reports matching "${queryRaw}". Showing top ${topMatches.length} results:`,
        reportCards: topMatches,
        suggestionChips: ['Filter results', 'Search by Work Order #'],
      };
    }

    return {
      text: `وجدت ${matchedReports.length} بلاغات مطابقة لـ "${queryRaw}". إليك النتائج (أعرض أول ${topMatches.length}):`,
      reportCards: topMatches,
      suggestionChips: ['تصفية النتائج', 'البحث برقم أمر العمل'],
    };
  }

  // Ambiguous / Not found fallback with smart clarification
  if (lang === 'en') {
    const fallbackChips = context.isOwner
      ? ['System Workflow Diagram', 'Two deletion modes', 'How to ban a user?', 'Export Excel report']
      : ['System Workflow Diagram', 'How to add a new report?', 'Export Excel file', 'Change appearance & theme'];

    return {
      text: `Could not find any report or feature matching "${queryRaw}".\nDid you mean to search by another report ID, or learn about tools like report registration, Excel exports, or system workflow?`,
      suggestionChips: fallbackChips,
    };
  }

  const fallbackChips = context.isOwner
    ? ['طريقة عمل النظام', 'طريقتا الحذف', 'كيف أحظر مستخدماً؟', 'تصدير تقرير Excel']
    : ['طريقة عمل النظام', 'كيف أضيف بلاغاً جديداً؟', 'تصدير ملف Excel', 'تغيير المظهر والثيم'];

  return {
    text: `لم أجد أي بلاغ أو ميزة تطابق "${queryRaw}".\nهل تقصد الاستعلام عن بلاغ برقم آخر، أم شرح إحدى أدوات التطبيق مثل تسجيل البلاغات، التصدير، أو مخطط عمل النظام؟`,
    suggestionChips: fallbackChips,
  };
}
