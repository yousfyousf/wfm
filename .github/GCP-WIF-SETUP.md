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
- `SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` — لو عندك database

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

الحل المدمج في الكود: عند ضبط أسرار Cloud SQL التالية في GitHub Actions
يُحفظ المجتمع (بوستات، تعليقات، محادثات، ملفات شخصية، ملاحظات، وسجل
المحذوفات) في جدول Postgres اسمه `wfm_social_store` يُنشأ تلقائياً،
وينجو من النشر وإعادة التشغيل وتعدد الـinstances:

- `SQL_HOST` — عنوان/اسم اتصال Cloud SQL Postgres (أو IP)
- `SQL_PORT` — غالباً `5432`
- `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`

تأكد أن حساب Cloud Run له صلاحية الوصول لقاعدة البيانات (Cloud SQL Client
+ شبكة/موصّل مناسب)، وأن المستخدم له صلاحية CREATE TABLE في القاعدة.
عند أول تشغيل تُدمج أي بيانات محلية موجودة في القاعدة تلقائياً.
بديل آخر: تركيب volume دائم (مثل GCS FUSE) وضبط `DATA_DIR` على مساره،
مع `--max-instances=1` لتجنب اختلاف النسخ بين الـinstances.
