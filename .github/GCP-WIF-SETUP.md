# GCP WIF Setup Guide (بدون gcloud)

## الخطوة 1: أنشئ Service Account
1. اذهب على: `https://console.cloud.google.com/iam-credentials/service-accounts`
2. اختر مشروعك: `utilitarian-dolphin-7xjsq`
3. اضغط **Create Service Account**
4. اسم: `github-deployer` | Description: `GitHub Actions Deployer`
5. **Enable Workload Identity Federation**: **NO**
6. Click **Done**
7. على صفحة الـ SA، اضغط **Permissions** → **Add to project**
8. أنشئ 2 roles:
   - `Cloud Run Admin` (`roles/run.admin`)
   - `Service Account User` (`roles/iam.serviceAccountUser`)

## الخطوة 2: أنشئ Workload Identity Pool
1. اذهب على: `https://console.cloud.google.com/iam/workload-identity-pools`
2. اختر مشروعك: `utilitarian-dolphin-7xjsq`
3. اضغط **Create Pool**
4. اسم: `github-pool` | Display name: `GitHub Actions Pool`
5. Click **Create**

## الخطوة 3: أنشئ OIDC Provider
1. داخل الـ Pool اللي أنشأته، اضغط **Create Provider**
2. اسم: `github-provider` | Display name: `GitHub Provider`
3. Attribute mapping (سكوب repository):
   ```
   google.subject: assertion.sub
   attribute.actor: assertion.actor
   attribute.repository: assertion.repository
   ```
4. Issuer URL: `https://token.actions.githubusercontent.com`
5. Click **Create**

## الخطوة 4: اربط الـ SA بالـ Pool (repo-scoped)
1. ارجع لصفحة الـ Service Account: `github-deployer`
2. في تبويب **Workload Identity Federation** → **Add to pool**
3. اختر: `github-pool`
4. Role: `Workload Identity User`
5. في **Attribute** اكتب:
   ```
   attribute.repository = yousfyousf/wfm
   ```
6. Click **Save**

## الخطوة 5: انسخ القيم لـ GitHub Secrets
1. من نفس صفحة الـ Provider، انسخ:
   - **WIF_PROVIDER**: `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github-pool/providers/github-provider`
     (استبدل `PROJECT_NUMBER` بالرقم من: `https://console.cloud.google.com/project/<name>/settings`)
   - **GCP_SERVICE_ACCOUNT**: `github-deployer@utilitarian-dolphin-7xjsq.iam.gserviceaccount.com`

2. اذهب على: `https://github.com/yousfyousf/wfm/settings/secrets/actions`
3. أنشئ 2 secrets بالقيم اللي فوق:
   - `WIF_PROVIDER`
   - `GCP_SERVICE_ACCOUNT`

## الخطوة 6 (اختياري): باقي الـ Secrets
أنشئ أي secrets تانية محتاجها في الـ server:
- `DASHBOARD_SECRET_KEY` — أي string طويل
- `RESEND_API_KEY` — لو عايز ترسل إيميلات
- `GEMINI_API_KEY` — لو عايز AI
- `DATABASE_URL` — رابط Postgres واحد (مجاني من Neon/Supabase، انظر قسم Community persistence تحت)
- أو `SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` — لو عندك Cloud SQL

---

## بعد كده:
`git push origin main` → GitHub Actions يبني وينشر لـ Cloud Run تلقائياً ✅

## Secret Manager (اختياري — موصى به)
بدل تمرير الأسرار كمتغيرات بيئة عادية في Cloud Run، أنشئها في Secret Manager
ثم فعّل متغير المستودع `USE_SECRET_MANAGER=true` (Settings → Secrets and
variables → Actions → Variables). أسماء الأسرار المتوقعة في workflow النشر:
`dashboard-secret-key`, `resend-api-key`, `smtp-pass`, `composio-api-key`,
`sql-password`, `gemini-api-key`, `sync-webhook-url` (كلها `:latest`).
امنح حساب الخدمة الذي يشغّل خدمة Cloud Run دور
`roles/secretmanager.secretAccessor` على هذه الأسرار فقط، وامنح حساب
النشر `roles/secretmanager.viewer` عند الحاجة. بدون تفعيل المتغير يستمر
النشر الحالي بمتغيرات البيئة كما هو.


## Community persistence (بوستات ورسائل المجتمع) — مطلوب حتى لا تختفي عند التحديث

نظام ملفات حاوية Cloud Run مؤقت، وكل instance له نسخته. بدون قاعدة بيانات
ستختفي البوستات/الرسائل أو ترجع لنسخة قديمة عند كل نشر أو إعادة تشغيل.

الحل المدمج في الكود: عند ضبط قاعدة Postgres يُحفظ المجتمع (بوستات،
تعليقات، محادثات، ملفات شخصية، ملاحظات، وسجل المحذوفات) في جدول اسمه
`wfm_social_store` يُنشأ تلقائياً، وينجو من النشر وإعادة التشغيل وتعدد
الـinstances. عند أول تشغيل تُدمج أي بيانات محلية موجودة في القاعدة تلقائياً.
يكفي **متغير واحد** `DATABASE_URL` (له الأولوية)، أو متغيرات Cloud SQL
الخمسة القديمة (`SQL_HOST/SQL_PORT/SQL_USER/SQL_PASSWORD/SQL_DB_NAME`) كما هي.

### الخيار المجاني الموصى به: Neon (Postgres مجاني، بدون بطاقة)

1. أنشئ حساباً مجانياً على `https://neon.tech` (تسجيل بـGitHub أو Google).
   لا يُطلب منك إنشاء الحساب إلا بنفسك — لا تشارك كلمة مروره مع أحد.
2. **Create project**: اختر اسماً مثل `wfm`، ومنطقة قريبة من منطقة
   Cloud Run (الخدمة في `asia-southeast1`؛ أقرب مناطق Neon المجانية عادة
   Singapore `ap-southeast-1` إن ظهرت لك).
3. من صفحة المشروع اضغط **Connect**، وفعّل خيار **Pooled connection**
   (العنوان الذي يحتوي `-pooler`)، وانسخ رابط الاتصال كاملاً. شكله:
   `postgresql://USER:PASSWORD@ep-xxxx-pooler.REGION.aws.neon.tech/neondb?sslmode=require`
4. أضفه سراً في GitHub: `https://github.com/yousfyousf/wfm/settings/secrets/actions`
   → **New repository secret** → الاسم `DATABASE_URL` والقيمة هي الرابط كاملاً.
   (لو تنشر من AI Studio بدل GitHub: ضع نفس المتغير `DATABASE_URL` في
   إعدادات البيئة/الأسرار هناك إن أتاحها.)
5. انشر من جديد (`git push origin main` أو إعادة نشر AI Studio). في سجل
   Cloud Run يجب أن ترى: `Community store: durable Postgres storage active`.
   اختبر: انشر بوستاً، أعد النشر، وتأكد أنه ما زال موجوداً.

ملاحظات صريحة عن المجاني: Neon المجاني له حدود تخزين/ساعات حساب شهرية
وقد «ينام» عند الخمول فيستغرق أول اتصال بعده ثوانٍ إضافية (الكود ينتظر
حتى 15 ثانية للاتصال ويعيد المحاولة عند انقطاع الخمول). حجم بيانات
المجتمع هنا صغير (JSON واحد لكل مجموعة) فالحدود تكفي عادة. الرابط يحتوي
كلمة المرور: لا تلصقه في الكود أو الشات، وإذا تسرّب غيّر كلمة المرور من
لوحة Neon وحدّث السر.

### بديل مجاني: Supabase

1. حساب مجاني على `https://supabase.com` → **New project** (اختر كلمة
   مرور قاعدة قوية واحفظها).
2. **Project Settings → Database → Connection string**: انسخ رابط
   **Session pooler** (منفذ `5432`) أو **Transaction pooler** (`6543`)،
   واستبدل `[YOUR-PASSWORD]` بكلمة المرور. شكله:
   `postgresql://postgres.xxxx:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres`
3. أضفه سراً `DATABASE_URL` كما في خطوة Neon رقم 4 ثم أعد النشر.
   تنبيه: مشاريع Supabase المجانية قد تُوقَف مؤقتاً بعد فترة خمول طويلة
   (نحو أسبوع) وتحتاج استئنافاً يدوياً من اللوحة — لهذا Neon أريح هنا.

### Cloud SQL (الطريقة القديمة، مدفوعة عادة)

- `SQL_HOST` — عنوان/اسم اتصال Cloud SQL Postgres (أو IP)
- `SQL_PORT` — غالباً `5432`، و`SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`
- اختياري: `SQL_SSL=true` أو `SQL_SSLMODE=require|verify-full` لتفعيل TLS،
  و`SQL_POOL_MAX` (افتراضي 5، و3 مع `DATABASE_URL`، بحد أقصى 10).

تأكد أن حساب Cloud Run له صلاحية الوصول لقاعدة البيانات، وأن المستخدم له
صلاحية CREATE TABLE في القاعدة. بديل آخر: تركيب volume دائم (مثل GCS FUSE)
وضبط `DATA_DIR` على مساره، مع `--max-instances=1` لتجنب اختلاف النسخ.
