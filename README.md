# نظام إدارة ومتابعة البلاغات — Web + Windows EXE + Android APK

تطبيق متكامل باللغة العربية (`RTL`) لإدارة ومتابعة البلاغات الميدانية مع **محرر إكسيل تفاعلي كامل داخل التطبيق**، رسوم بيانية، تنبيهات تأخير الإسناد، تصدير واستيراد Excel وPDF، ودعم العمل على:
- **الويب** (`Vite + React + Express`)
- **ويندوز (`EXE`)**: نسخة Electron كاملة + نسخة سطح المكتب Python (`PyQt6`)
- **أندرويد (`APK`)**: نسخة أندرويد كاملة عبر `Capacitor`

---

## البناء التلقائي على GitHub (EXE + APK معاً)

بمجرد رفع هذا المستودع إلى GitHub:
1. افتح تبويب **Actions** في مستودعك على GitHub.
2. سيعمل مسار العمل **Build Windows EXE & Android APK** تلقائياً عند كل `push` على `main`/`master` أو عند تشغيله يدوياً (`Run workflow`).
3. بعد انتهاء التشغيل ستجد في قسم **Artifacts** الملفات الجاهزة للتحميل:
   - `BalaghatTracker-Windows-EXE` (ملف التثبيت + النسخة المحمولة `.exe` للتطبيق الكامل)
   - `BalaghatTracker-PyQt6-EXE` (ملف `.exe` لنسخة بايثون PyQt6)
   - `BalaghatTracker-Android-APK` (`BalaghatTracker-Android.apk` لتثبيته على أي هاتف أندرويد)
4. عند عمل Tag مثل `v1.0.0`، يتم نشر كل ملفات `.exe` و`.apk` تلقائياً في **GitHub Releases**.

---

## البناء المحلي على جهازك

### 1. بناء نسخة الويندوز (`EXE`) — التطبيق الكامل
```powershell
cd desktop-electron
.\build-exe.ps1
```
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
