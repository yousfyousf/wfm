export interface OperatorProfile {
  name: string;
  phone: string;
  hasCompletedOnboarding: boolean;
  autoCheckUpdates: boolean;
  hideSplashOnStartup: boolean;
}

export const CURRENT_APP_VERSION = '1.1.0';

export const DEFAULT_OPERATOR_PROFILE: OperatorProfile = {
  name: '',
  phone: '',
  hasCompletedOnboarding: false,
  autoCheckUpdates: true,
  hideSplashOnStartup: false,
};

export const STORAGE_OPERATOR_PROFILE_KEY = 'balaghat_operator_profile_v1';

export function normalizePhoneNumber(raw: string): string {
  if (!raw) return '';
  // Convert Arabic-Indic numerals (٠-٩) to standard (0-9)
  const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let cleaned = raw.trim();
  for (let i = 0; i < 10; i++) {
    cleaned = cleaned.replaceAll(arabicDigits[i], String(i));
  }
  return cleaned.replace(/[^\d+]/g, '');
}

export function validateOperatorProfile(profile: {
  name: string;
  phone: string;
}): { isValid: boolean; error?: string } {
  const name = (profile.name || '').trim();
  if (!name) {
    return { isValid: false, error: 'يرجى إدخال اسم المستخدم الكامل.' };
  }
  if (name.length < 2) {
    return { isValid: false, error: 'اسم المستخدم يجب أن يتكون من حرفين على الأقل.' };
  }

  const phone = normalizePhoneNumber(profile.phone || '');
  if (!phone) {
    return { isValid: false, error: 'يرجى إدخال رقم الهاتف للتواصل والتوثيق.' };
  }
  const digitsOnly = phone.replace(/\D/g, '');
  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return { isValid: false, error: 'رقم الهاتف غير صالح، يجب أن يحتوي على 7 إلى 15 رقماً.' };
  }

  return { isValid: true };
}

export function loadOperatorProfile(): OperatorProfile {
  if (typeof window === 'undefined') return { ...DEFAULT_OPERATOR_PROFILE };
  try {
    const raw = localStorage.getItem(STORAGE_OPERATOR_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_OPERATOR_PROFILE,
        ...parsed,
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_OPERATOR_PROFILE };
}

export function saveOperatorProfile(profile: OperatorProfile): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_OPERATOR_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export interface AppUpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseTitle: string;
  releaseNotes: string;
  exeDownloadUrl: string;
  apkDownloadUrl: string;
  publishedDate: string;
  checkedAt: string;
}

export function compareSemver(current: string, target: string): number {
  const parse = (v: string) =>
    v.replace(/^[^\d]*/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const [c1 = 0, c2 = 0, c3 = 0] = parse(current);
  const [t1 = 0, t2 = 0, t3 = 0] = parse(target);

  if (t1 !== c1) return t1 - c1;
  if (t2 !== c2) return t2 - c2;
  return t3 - c3;
}

export async function checkAppUpdates(
  currentVersion: string = CURRENT_APP_VERSION,
  mockTargetVersion?: string
): Promise<AppUpdateCheckResult> {
  const now = new Date();
  const checkedAt = now.toLocaleString('ar-SA');

  // If mockTargetVersion is specified (for unit tests or simulation)
  if (mockTargetVersion) {
    const hasUpdate = compareSemver(currentVersion, mockTargetVersion) > 0;
    return {
      currentVersion,
      latestVersion: mockTargetVersion,
      hasUpdate,
      releaseTitle: hasUpdate ? `تحديث جديد متاح ${mockTargetVersion}` : 'النسخة محدثة',
      releaseNotes: hasUpdate
        ? 'تحسينات في سرعة التثبيت، دعم ويندوز NSIS، ومزامنة إكسيل الفورية.'
        : 'أنت تستخدم أحدث إصدار متوفر.',
      exeDownloadUrl: '/api/download-exe',
      apkDownloadUrl: '/api/download-apk',
      publishedDate: now.toISOString().slice(0, 10),
      checkedAt,
    };
  }

  try {
    // 1) Check server-hosted version.json at root path first
    const localVersionRes = await fetch('./version.json', { cache: 'no-store' });
    if (localVersionRes.ok) {
      const localData = (await localVersionRes.json()) as {
        version?: string;
        releaseTitle?: string;
        releaseNotes?: string;
        exeDownloadUrl?: string;
        apkDownloadUrl?: string;
        publishedDate?: string;
      };
      const serverVersion = (localData.version || '').replace(/^[^\d]*/, '');
      if (serverVersion) {
        const hasUpdate = compareSemver(currentVersion, serverVersion) > 0;
        return {
          currentVersion,
          latestVersion: serverVersion,
          hasUpdate,
          releaseTitle:
            localData.releaseTitle ||
            (hasUpdate
              ? `تحديث جديد متاح ${serverVersion}`
              : `الإصدار ${serverVersion} محدث`),
          releaseNotes:
            localData.releaseNotes ||
            (hasUpdate
              ? 'تحسينات جديدة وإصلاحات متوفرة للتحميل.'
              : 'أنت تستخدم أحدث إصدار متوفر حالياً.'),
          exeDownloadUrl: localData.exeDownloadUrl || '/api/download-exe',
          apkDownloadUrl: localData.apkDownloadUrl || '/api/download-apk',
          publishedDate: localData.publishedDate || now.toISOString().slice(0, 10),
          checkedAt,
        };
      }
    }
  } catch {
    // ignore local version.json fetch errors and try GitHub releases
  }

  try {
    // 2) Fallback: Check GitHub releases API (supports both /latest and /releases list)
    let releaseData: any = null;
    const latestRes = await fetch(
      'https://api.github.com/repos/yousfyousf/wfm/releases/latest',
      { headers: { Accept: 'application/vnd.github.v3+json' } }
    );
    if (latestRes.ok) {
      releaseData = await latestRes.json();
    } else {
      const listRes = await fetch(
        'https://api.github.com/repos/yousfyousf/wfm/releases',
        { headers: { Accept: 'application/vnd.github.v3+json' } }
      );
      if (listRes.ok) {
        const list = await listRes.json();
        if (Array.isArray(list) && list.length > 0) {
          releaseData = list[0];
        }
      }
    }

    if (releaseData) {
      const latestTag = (releaseData.tag_name || releaseData.name || '').replace(/^[^\d]*/, '');
      const hasUpdate = latestTag ? compareSemver(currentVersion, latestTag) > 0 : false;

      let exeUrl = 'https://github.com/yousfyousf/wfm/releases/latest';
      let apkUrl = 'https://github.com/yousfyousf/wfm/releases/latest';
      if (Array.isArray(releaseData.assets)) {
        const exeAsset = releaseData.assets.find((a: { name?: string }) =>
          a.name?.toLowerCase().endsWith('.exe')
        );
        const apkAsset = releaseData.assets.find((a: { name?: string }) =>
          a.name?.toLowerCase().endsWith('.apk')
        );
        if (exeAsset?.browser_download_url) exeUrl = exeAsset.browser_download_url;
        if (apkAsset?.browser_download_url) apkUrl = apkAsset.browser_download_url;
      }

      return {
        currentVersion,
        latestVersion: latestTag || currentVersion,
        hasUpdate,
        releaseTitle: releaseData.name || `تحديث جديد متاح ${latestTag}`,
        releaseNotes: releaseData.body || 'تحسينات عامة في استقرار النظام، وتحديث مزامنة إكسيل.',
        exeDownloadUrl: exeUrl,
        apkDownloadUrl: apkUrl,
        publishedDate: releaseData.published_at ? releaseData.published_at.slice(0, 10) : now.toISOString().slice(0, 10),
        checkedAt,
      };
    }
  } catch {
    // Network or rate-limit fallback
  }

  // Graceful fallback when offline or GitHub API rate-limited
  return {
    currentVersion,
    latestVersion: currentVersion,
    hasUpdate: false,
    releaseTitle: `إصدار ${currentVersion}`,
    releaseNotes: 'أنت تستخدم أحدث إصدار معتمد ومستقر للنظام.',
    exeDownloadUrl: '/api/download-exe',
    apkDownloadUrl: '/api/download-apk',
    publishedDate: now.toISOString().slice(0, 10),
    checkedAt,
  };
}
