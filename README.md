# نظام المتابعة — Web + Windows EXE + Android APK

تطبيق متكامل باللغة العربية (`RTL`) لإدارة ومتابعة البلاغات الميدانية مع **محرر إكسيل تفاعلي كامل داخل التطبيق**، رسوم بيانية، تنبيهات تأخير الإسناد، تصدير واستيراد Excel وPDF، ودعم العمل على:
- **الويب** (`Vite + React + Express`)
- **ويندوز (`EXE`)**: نسخة Electron كاملة + نسخة سطح المكتب Python (`PyQt6`)
- **أندرويد (`APK`)**: نسخة أندرويد كاملة عبر `Capacitor`

---

> اسم البرنامج الظاهر للمستخدم في كل مكان هو **«نظام المتابعة»**. أسماء ملفات الإصدار (`BalaghatTracker-Setup-x64.exe` وغيرها) ومعرّف التطبيق ومجلدات المزامنة الداخلية باقية كما هي عمداً حتى لا ينكسر التحديث من الإصدارات السابقة ولا تضيع البيانات.

## التثبيت على ويندوز

1. افتح صفحة **[Releases](https://github.com/yousfyousf/wfm/releases/latest)** في المستودع
2. من قائمة **Assets** نزّل الملف **`BalaghatTracker-Setup-x64.exe`**.
3. افتح الملف. إذا ظهرت رسالة **"Windows protected your PC"** اضغط **More info** ثم **Run anyway** — تظهر لأن البرنامج غير موقّع رقمياً فقط.
4. اختر مكان التثبيت واضغط **Install**. سيظهر اختصار **نظام المتابعة** على سطح المكتب وفي قائمة ابدأ.

| الملف | الاستخدام |
|---|---|
| `BalaghatTracker-Setup-x64.exe` | ملف التثبيت (الموصى به) — لا يحتاج صلاحيات مدير |
| `BalaghatTracker-Portable-x64.exe` | يعمل مباشرة بدون تثبيت (مفيد لو التثبيت ممنوع على الجهاز) |
| `BalaghatTracker-PyQt6.exe` | نسخة بايثون PyQt6 |
| `BalaghatTracker-Android.apk` | نسخة أندرويد |

- **بياناتك محفوظة** في مجلد المستخدم (`%APPDATA%\BalaghatTracker`) وتبقى كما هي عند تثبيت نسخة أحدث فوق القديمة أو عند إلغاء التثبيت.
- **التحديث**: نزّل ملف التثبيت الجديد وثبّته فوق النسخة الحالية.
- **إلغاء التثبيت**: من إعدادات ويندوز ← التطبيقات ← "نظام المتابعة".

---

## البناء التلقائي على GitHub

مسار العمل **Build Windows EXE & Android APK** (`.github/workflows/build-exe-apk.yml`) يعمل تلقائياً:

- **عند كل `push` على الفرع `main`**: يشغّل الاختبارات، ثم يبني كل النسخ ويرفعها إلى إصدار باسم **`latest-build`** في صفحة Releases (يُستبدل في كل مرة بأحدث نسخة).
- **عند رفع Tag مثل `v1.0.1`**: يُنشئ إصداراً مستقلاً بهذا الرقم ويضبط رقم إصدار البرنامج عليه.
- **يدوياً**: من تبويب **Actions** ← **Build Windows EXE & Android APK** ← **Run workflow**.

> الملفات تُرفع إلى **Releases** وليس إلى **Artifacts**، لأن مساحة Artifacts في الحساب المجاني محدودة (500MB لكل الحساب) وامتلاؤها كان يوقف البناء بالكامل. التعديلات على ملفات `.md` فقط لا تشغّل البناء.

---

## البناء المحلي على جهازك

### 1. بناء نسخة الويندوز (`EXE`) — التطبيق الكامل
يتطلب تثبيت [Node.js](https://nodejs.org) (نسخة LTS). من PowerShell:
```powershell
cd desktop-electron
powershell -ExecutionPolicy Bypass -File .\build-exe.ps1
```
أو من مجلد المشروع الرئيسي: `npm run dist:win`.
الملفات الناتجة تكون في `desktop-electron\release`.

أو لنسخة بايثون `PyQt6`:
```bat
cd python_app
build_exe.bat
```

### 2. بناء نسخة الأندرويد (`APK`)
يتطلب تثبيت Node.js + Java 17 + Android SDK:
```bash
cd mobile-android
./build-apk.sh
```
(وعلى ويندوز PowerShell: `.\build-apk.ps1`).
