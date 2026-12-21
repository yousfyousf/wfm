export interface OperatorProfile {
  name: string;
  phone: string;
  hasCompletedOnboarding: boolean;
  autoCheckUpdates: boolean;
  hideSplashOnStartup: boolean;
}

import {
  CURRENT_APP_VERSION,
  LOCKED_UPDATE_REPO,
  comparePublishTimestamps,
  compareVersions,
  evaluateUpdateAvailability,
  extractSemver,
  formatVersion,
  fetchRemoteVersionJson,
  getUpdateChannelPreference,
  getEffectiveLocalPublishedTimestamp,
  pickNewestTimestamp,
  selectLatestCompletePreviewRelease,
  saveInstalledPublishedTimestamp,
  saveUpdateChannelPreference,
  verifyVersionAgainstRemote,
  notifyUserOfUpdateVersion,
  type PublishDateComparison,
  type VersionManifest,
  type VersionNotificationPayload,
  type UpdateChannel,
} from './versionTracker';
import { createPreUpgradeBackup } from './appStorage';
import { ResumableApkDownload } from './resumableApkDownload';

export {
  CURRENT_APP_VERSION,
  LOCKED_UPDATE_REPO,
  formatVersion,
  fetchRemoteVersionJson,
  getUpdateChannelPreference,
  saveUpdateChannelPreference,
  verifyVersionAgainstRemote,
  notifyUserOfUpdateVersion,
  comparePublishTimestamps,
  evaluateUpdateAvailability,
  getEffectiveLocalPublishedTimestamp,
  saveInstalledPublishedTimestamp,
};
export type { PublishDateComparison, VersionManifest, VersionNotificationPayload, UpdateChannel };

export const DEFAULT_OPERATOR_PROFILE: OperatorProfile = {
  name: '',
  phone: '',
  hasCompletedOnboarding: false,
  autoCheckUpdates: true,
  hideSplashOnStartup: false,
};

export const STORAGE_OPERATOR_PROFILE_KEY = 'balaghat_operator_profile_v1';

const memoryStorageMap = new Map<string, string>();

function getStorageItem(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem(key);
      if (val !== null) return val;
    }
  } catch {
    // ignore
  }
  return memoryStorageMap.get(key) || null;
}

function setStorageItem(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, val);
    }
  } catch {
    // ignore
  }
  memoryStorageMap.set(key, val);
}

function removeStorageItem(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  memoryStorageMap.delete(key);
}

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
  try {
    const raw = getStorageItem(STORAGE_OPERATOR_PROFILE_KEY);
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
  try {
    setStorageItem(STORAGE_OPERATOR_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function extractSemverFromText(text?: string): string {
  return extractSemver(text);
}

export interface AppUpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  /** True when a newer release exists but the user previously skipped it
   *  (silent checks stay quiet; a manual check still offers the update). */
  isSkippedVersion?: boolean;
  updateReason?: 'newer_version' | 'newer_publish_date';
  releaseTitle: string;
  releaseNotes: string;
  exeDownloadUrl: string;
  apkDownloadUrl: string;
  exeSizeBytes?: number;
  apkSizeBytes?: number;
  exeAssetName?: string;
  apkAssetName?: string;
  /** GitHub-published SHA-256 (hex, no prefix) when the asset exposes one. */
  exeSha256?: string;
  apkSha256?: string;
  portableExeDownloadUrl?: string;
  portableExeSizeBytes?: number;
  portableExeSha256?: string;
  publishedDate: string;
  publishedAt?: string;
  localPublishedDate?: string;
  dateComparison?: 'remote_newer' | 'same' | 'local_newer';
  checkedAt: string;
  source?:
    | 'github'
    | 'server_version'
    | 'github_private_or_not_found'
    | 'offline'
    | 'mock';
  commitSha?: string;
  noticeMessage?: string;
  channel?: UpdateChannel;
  isPrerelease?: boolean;
}

export function formatReleaseAssetSize(
  bytes: number | undefined,
  lang: 'ar' | 'en' = 'ar'
): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (bytes >= gb) {
    const val = (bytes / gb).toFixed(2);
    return lang === 'en' ? `${val} GB` : `${val} جيجابايت`;
  }
  if (bytes >= mb) {
    const val = (bytes / mb).toFixed(1);
    return lang === 'en' ? `${val} MB` : `${val} ميجابايت`;
  }
  const val = Math.max(1, Math.round(bytes / kb));
  return lang === 'en' ? `${val} KB` : `${val} كيلوبايت`;
}

export function formatReleaseDate(
  dateStr: string | undefined,
  lang: 'ar' | 'en' = 'ar'
): string {
  if (!dateStr || !dateStr.trim()) {
    return lang === 'en' ? 'Unspecified' : 'غير متوفر';
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) {
    return dateStr.slice(0, 10);
  }
  try {
    return parsed.toLocaleDateString(lang === 'en' ? 'en-US' : 'ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return dateStr.slice(0, 10);
  }
}

export function compareSemver(current: string, target: string): number {
  return compareVersions(current, target);
}

/** Rolling-release asset URLs on the pinned repo. Used whenever a check
 *  path only knows a relative /api/download-* placeholder (which native
 *  Android/Electron cannot install from). */
export const PINNED_EXE_DOWNLOAD_URL =
  'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe';
export const PINNED_PORTABLE_EXE_DOWNLOAD_URL =
  'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Portable-x64.exe';
export const PINNED_APK_DOWNLOAD_URL =
  'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Android.apk';
export const PINNED_PREVIEW_EXE_DOWNLOAD_URL =
  'https://github.com/yousfyousf/wfm/releases/download/preview-build/BalaghatTracker-Setup-x64.exe';
export const PINNED_PREVIEW_PORTABLE_EXE_DOWNLOAD_URL =
  'https://github.com/yousfyousf/wfm/releases/download/preview-build/BalaghatTracker-Portable-x64.exe';
export const PINNED_PREVIEW_APK_DOWNLOAD_URL =
  'https://github.com/yousfyousf/wfm/releases/download/preview-build/BalaghatTracker-Android.apk';

export function getPinnedUpdateAssetUrls(channel: UpdateChannel = 'stable') {
  return channel === 'preview'
    ? {
        exe: PINNED_PREVIEW_EXE_DOWNLOAD_URL,
        portableExe: PINNED_PREVIEW_PORTABLE_EXE_DOWNLOAD_URL,
        apk: PINNED_PREVIEW_APK_DOWNLOAD_URL,
      }
    : {
        exe: PINNED_EXE_DOWNLOAD_URL,
        portableExe: PINNED_PORTABLE_EXE_DOWNLOAD_URL,
        apk: PINNED_APK_DOWNLOAD_URL,
      };
}

export function pinnedAssetUrl(url: string | undefined, fallback: string): string {
  return url && /^https:\/\/github\.com\/yousfyousf\/wfm\//.test(url) ? url : fallback;
}

/**
 * Merge a fresh re-check into the update the window already knows about.
 * A re-check that fails or comes back stale (cloud proxy answering with
 * the caller's own version when its GitHub API access is rate-limited)
 * must never erase a known newer update — that is exactly how the
 * install button used to report "already up to date" for v2.0.47 while
 * v2.0.48 was on screen.
 */
export function mergeUpdateCheckResults(
  known: AppUpdateCheckResult | null,
  fresh: AppUpdateCheckResult
): AppUpdateCheckResult {
  if (!known) return fresh;
  // Results must not cross channels: a newer stable result or its assets must
  // never replace a preview check after the user switches channels.
  if ((known.channel || 'stable') !== (fresh.channel || 'stable')) return fresh;
  const channelAssets = getPinnedUpdateAssetUrls(fresh.channel || 'stable');
  const knownLatest = extractSemverFromText(known.latestVersion);
  const freshLatest = extractSemverFromText(fresh.latestVersion);
  if (knownLatest && compareSemver(freshLatest || known.currentVersion, knownLatest) > 0) {
    return {
      ...known,
      hasUpdate: true,
      updateReason: 'newer_version',
      isSkippedVersion: false,
      checkedAt: fresh.checkedAt || known.checkedAt,
    };
  }
  if (knownLatest && freshLatest && compareSemver(knownLatest, freshLatest) === 0) {
    return {
      ...known,
      ...fresh,
      exeDownloadUrl: pinnedAssetUrl(fresh.exeDownloadUrl, pinnedAssetUrl(known.exeDownloadUrl, channelAssets.exe)),
      apkDownloadUrl: pinnedAssetUrl(fresh.apkDownloadUrl, pinnedAssetUrl(known.apkDownloadUrl, channelAssets.apk)),
      exeSizeBytes: fresh.exeSizeBytes ?? known.exeSizeBytes,
      apkSizeBytes: fresh.apkSizeBytes ?? known.apkSizeBytes,
      exeSha256: fresh.exeSha256 ?? known.exeSha256,
      apkSha256: fresh.apkSha256 ?? known.apkSha256,
      portableExeDownloadUrl: fresh.portableExeDownloadUrl ?? known.portableExeDownloadUrl,
      portableExeSizeBytes: fresh.portableExeSizeBytes ?? known.portableExeSizeBytes,
      portableExeSha256: fresh.portableExeSha256 ?? known.portableExeSha256,
    };
  }
  return fresh;
}

interface LocalVersionJson {
  version?: string;
  releaseTitle?: string;
  releaseNotes?: string;
  exeDownloadUrl?: string;
  apkDownloadUrl?: string;
  publishedDate?: string;
  publishedAt?: string;
}

export function formatUpdateSpeed(bytesPerSec: number | undefined | null, lang: 'ar' | 'en' = 'ar'): string | null {
  if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return null;
  if (bytesPerSec >= 1048576) return `${(bytesPerSec / 1048576).toFixed(1)} ${lang === 'en' ? 'MB/s' : 'ميجا/ث'}`;
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} ${lang === 'en' ? 'KB/s' : 'كيلو/ث'}`;
}

export function formatUpdateEta(etaSeconds: number | undefined | null, lang: 'ar' | 'en' = 'ar'): string | null {
  if (etaSeconds == null || !Number.isFinite(etaSeconds) || etaSeconds < 0) return null;
  const total = Math.round(etaSeconds);
  if (total < 60) return lang === 'en' ? `~${total}s left` : `متبقي ~${total} ثانية`;
  const m = Math.floor(total / 60); const sec = total % 60;
  if (m < 60) return lang === 'en' ? `~${m}m ${sec}s left` : `متبقي ~${m} دقيقة${sec ? ` و${sec} ثانية` : ''}`;
  const h = Math.floor(m / 60);
  return lang === 'en' ? `~${h}h ${m % 60}m left` : `متبقي ~${h} ساعة و${m % 60} دقيقة`;
}

export function formatUpdateCheckedAt(value: string | undefined | null, lang: 'ar' | 'en' = 'ar'): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const locale = lang === 'en' ? 'en-GB' : 'ar-SA-u-ca-gregory';
  try {
    return new Intl.DateTimeFormat(locale, {
      calendar: 'gregory',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Strip raw Markdown so release notes read cleanly in the update window. */
export function cleanReleaseNotes(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseGitHubAssetDigest(digest: unknown): string | undefined {
  return typeof digest === 'string' && /^sha256:[0-9a-f]{64}$/i.test(digest)
    ? digest.slice('sha256:'.length).toLowerCase()
    : undefined;
}

export async function checkAppUpdates(
  currentVersion: string = CURRENT_APP_VERSION,
  mockTargetVersion?: string,
  options?: { forceGithub?: boolean; localPublishedDate?: string; ignoreSkippedVersion?: boolean; channel?: UpdateChannel }
): Promise<AppUpdateCheckResult> {
  const now = new Date();
  const checkedAt = now.toISOString();
  const channel = options?.channel || getUpdateChannelPreference();
  const channelAssets = getPinnedUpdateAssetUrls(channel);
  // A skipped version only silences automatic/background checks. A manual
  // check (user pressed "check again") must offer the update again —
  // otherwise the window claims "up to date" while GitHub is newer and
  // shows no install button (seen with current 2.0.40 vs GitHub 2.0.45).
  const isVersionSkipped = (version: string): boolean => {
    if (options?.ignoreSkippedVersion || !version) return false;
    const skippedVer = getStorageItem(SKIPPED_VERSION_STORAGE_KEY);
    return Boolean(skippedVer && compareSemver(skippedVer, version) === 0);
  };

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
      exeDownloadUrl: channelAssets.exe,
      apkDownloadUrl: channelAssets.apk,
      publishedDate: now.toISOString().slice(0, 10),
      checkedAt,
      source: 'mock',
      channel,
      isPrerelease: channel === 'preview',
    };
  }

  let localVersionMeta: LocalVersionJson | null = null;
  try {
    // 1) Check server-hosted ./version.json first (unless forceGithub is requested)
    if (!options?.forceGithub && channel === 'stable') {
      const localVersionRes = await fetch('./version.json', { cache: 'no-store' });
      if (localVersionRes.ok) {
        const localData = (await localVersionRes.json()) as LocalVersionJson;
        localVersionMeta = localData;
        const serverVersion = extractSemverFromText(localData.version);
        const isSkipped = isVersionSkipped(serverVersion);
        if (
          serverVersion &&
          compareSemver(currentVersion, serverVersion) > 0 &&
          !isSkipped
        ) {
          return {
            currentVersion,
            latestVersion: serverVersion,
            hasUpdate: true,
            releaseTitle:
              localData.releaseTitle || `تحديث جديد متاح ${serverVersion}`,
            releaseNotes:
              localData.releaseNotes || 'تحسينات جديدة وإصلاحات متوفرة للتحميل.',
            exeDownloadUrl: pinnedAssetUrl(localData.exeDownloadUrl, PINNED_EXE_DOWNLOAD_URL),
            apkDownloadUrl: pinnedAssetUrl(localData.apkDownloadUrl, PINNED_APK_DOWNLOAD_URL),
            publishedDate: localData.publishedDate || now.toISOString().slice(0, 10),
            checkedAt,
            source: 'server_version',
          };
        }
      }
    }
  } catch {
    // ignore local version.json fetch errors and check server update proxy
  }

  const effectiveLocalPublishedDate = pickNewestTimestamp(
    options?.localPublishedDate,
    getEffectiveLocalPublishedTimestamp(
      currentVersion,
      localVersionMeta?.version
        ? {
            version: localVersionMeta.version,
            publishedAt: localVersionMeta.publishedAt,
            publishedDate: localVersionMeta.publishedDate,
          }
        : null
    )
  );

  // 2) Check updates via server proxy (/api/github-updates) using locked server repository
  let proxyNoUpdateResult: AppUpdateCheckResult | null = null;
  const isFileProtocol =
    typeof window !== 'undefined' && window.location?.protocol === 'file:';
  if (!isFileProtocol) {
    try {
      const qParams = new URLSearchParams({ currentVersion, channel });
      if (effectiveLocalPublishedDate) {
        qParams.set('localPublishedDate', effectiveLocalPublishedDate);
      }

      const proxyRes = await fetch(
        `/api/github-updates?${qParams.toString()}`,
        { cache: 'no-store' }
      );
      if (proxyRes.ok) {
        const gh = (await proxyRes.json()) as {
          ok?: boolean;
          status?: string;
          latestVersion?: string;
          hasUpdate?: boolean;
          releaseTag?: string;
          releaseTitle?: string;
          releaseNotes?: string;
          exeDownloadUrl?: string;
          apkDownloadUrl?: string;
          exeSizeBytes?: number;
          apkSizeBytes?: number;
          exeAssetName?: string;
          apkAssetName?: string;
          exeSha256?: string;
          apkSha256?: string;
          portableExeDownloadUrl?: string;
          portableExeSizeBytes?: number;
          portableExeSha256?: string;
          publishedDate?: string;
          commitSha?: string;
          dateComparison?: 'remote_newer' | 'same' | 'local_newer';
          channel?: UpdateChannel;
          isPrerelease?: boolean;
        };

        if (
          gh &&
          gh.status === 'ok' &&
          (channel !== 'preview' || gh.channel === 'preview')
        ) {
          const latestVersion = extractSemverFromText(gh.latestVersion) || gh.latestVersion || currentVersion;
          const cmp = compareSemver(currentVersion, latestVersion);
          const newerSemver = cmp > 0;
          const isNewerByDate =
            cmp === 0 &&
            (gh.dateComparison === 'remote_newer' ||
              (gh as unknown as { updateReason?: string }).updateReason === 'newer_publish_date');
          const isSkipped = isVersionSkipped(latestVersion);
          const hasUpdate = (newerSemver || isNewerByDate) && !isSkipped;
          const updateReason: 'newer_version' | 'newer_publish_date' | undefined = isNewerByDate
            ? 'newer_publish_date'
            : newerSemver
            ? 'newer_version'
            : undefined;

          const proxyResult: AppUpdateCheckResult = {
            currentVersion,
            latestVersion,
            hasUpdate,
            isSkippedVersion: isSkipped && (newerSemver || isNewerByDate),
            updateReason: hasUpdate ? updateReason : undefined,
            releaseTitle:
              gh.releaseTitle ||
              (hasUpdate ? `تحديث جديد متاح ${latestVersion}` : `أنت تستخدم أحدث إصدار (${latestVersion})`),
            releaseNotes:
              gh.releaseNotes || 'تم فحص التحديثات بنجاح.',
            exeDownloadUrl: pinnedAssetUrl(gh.exeDownloadUrl, channelAssets.exe),
            apkDownloadUrl: pinnedAssetUrl(gh.apkDownloadUrl, channelAssets.apk),
            portableExeDownloadUrl: pinnedAssetUrl(gh.portableExeDownloadUrl, channelAssets.portableExe),
            ...(typeof gh.portableExeSizeBytes === 'number' ? { portableExeSizeBytes: gh.portableExeSizeBytes } : {}),
            ...(parseGitHubAssetDigest(gh.portableExeSha256 ? `sha256:${gh.portableExeSha256}` : undefined) ? { portableExeSha256: parseGitHubAssetDigest(`sha256:${gh.portableExeSha256}`) } : {}),
            ...(typeof gh.exeSizeBytes === 'number' ? { exeSizeBytes: gh.exeSizeBytes } : {}),
            ...(typeof gh.apkSizeBytes === 'number' ? { apkSizeBytes: gh.apkSizeBytes } : {}),
            ...(gh.exeAssetName ? { exeAssetName: gh.exeAssetName } : {}),
            ...(gh.apkAssetName ? { apkAssetName: gh.apkAssetName } : {}),
            ...(parseGitHubAssetDigest(gh.exeSha256 ? `sha256:${gh.exeSha256}` : undefined) ? { exeSha256: parseGitHubAssetDigest(`sha256:${gh.exeSha256}`) } : {}),
            ...(parseGitHubAssetDigest(gh.apkSha256 ? `sha256:${gh.apkSha256}` : undefined) ? { apkSha256: parseGitHubAssetDigest(`sha256:${gh.apkSha256}`) } : {}),
            publishedDate: gh.publishedDate || now.toISOString().slice(0, 10),
            localPublishedDate: effectiveLocalPublishedDate || undefined,
            dateComparison: gh.dateComparison,
            checkedAt,
            source: 'github',
            commitSha: gh.commitSha,
            channel: gh.channel || channel,
            isPrerelease: gh.isPrerelease,
          };
          // A proxy "no update" answer is not proof: when the cloud
          // server's GitHub API access is rate-limited it answers ok
          // with the caller's own version (live 2026-12-18). Only a
          // newer version/date from the proxy ends the check here;
          // otherwise verify directly against GitHub below and keep
          // this result only as a last-resort fallback.
          if (newerSemver || isNewerByDate) return proxyResult;
          proxyNoUpdateResult = proxyResult;
        }

        if (
          gh &&
          gh.status === 'private_or_not_found' &&
          (channel !== 'preview' || gh.channel === 'preview')
        ) {
          return {
            currentVersion,
            latestVersion: currentVersion,
            hasUpdate: false,
            releaseTitle:
              gh.releaseTitle || 'تعذر الوصول إلى خدمة التحديثات التلقائية',
            releaseNotes:
              gh.releaseNotes ||
              'خدمة التحقق التلقائي غير متاحة حالياً أو لا توجد إصدارات منشورة جديدة.',
            exeDownloadUrl: channelAssets.exe,
            apkDownloadUrl: channelAssets.apk,
            publishedDate: gh.publishedDate || now.toISOString().slice(0, 10),
            checkedAt,
            source: 'github_private_or_not_found',
            noticeMessage: gh.releaseNotes,
          };
        }
      }
    } catch {
      // fall through to standalone release check (e.g. Electron / Capacitor)
    }
  }

  // 3) Standalone release + repo manifest check (for Electron / Capacitor where Express server isn't running)
  try {
    let releaseData: Record<string, unknown> | null = null;
    let sawNotFound = false;
    const repoTarget = LOCKED_UPDATE_REPO;
    const directHeaders: Record<string, string> = { Accept: 'application/vnd.github.v3+json' };

    const latestRes = await fetch(
      channel === 'preview'
        ? `https://api.github.com/repos/${repoTarget}/releases?per_page=30`
        : `https://api.github.com/repos/${repoTarget}/releases/latest`,
      { headers: directHeaders, cache: 'no-store' }
    );
    if (latestRes.ok) {
      const releasePayload = await latestRes.json();
      if (channel === 'preview' && Array.isArray(releasePayload)) {
        releaseData = selectLatestCompletePreviewRelease(releasePayload, repoTarget);
        if (!releaseData) sawNotFound = true;
      } else if (releasePayload && typeof releasePayload === 'object') {
        releaseData = releasePayload as Record<string, unknown>;
      }
    } else {
      if (latestRes.status === 404) sawNotFound = true;
      const listRes = await fetch(
        `https://api.github.com/repos/${repoTarget}/releases?per_page=5`,
        { headers: directHeaders, cache: 'no-store' }
      );
        if (listRes.ok) {
          const list = (await listRes.json()) as unknown;
          if (Array.isArray(list) && list.length > 0) {
            releaseData = channel === 'preview'
              ? selectLatestCompletePreviewRelease(list, repoTarget)
              : list[0] as Record<string, unknown>;
            if (channel === 'preview' && !releaseData) sawNotFound = true;
            if (releaseData) sawNotFound = false;
          }
      } else if (listRes.status === 404) {
        sawNotFound = true;
      }
    }

    let remoteManifest: LocalVersionJson | null = null;
    // Raw manifest first: no GitHub API rate limit / auth involved, so a
    // throttled API can no longer hide a newer release.
    try {
      if (channel === 'preview') throw new Error('Preview releases do not use the stable manifest');
      const rawRes = await fetch(
        `https://raw.githubusercontent.com/${repoTarget}/main/public/version.json`,
        { cache: 'no-store' }
      );
      if (rawRes.ok) {
        const parsed = (await rawRes.json()) as LocalVersionJson;
        if (parsed && typeof parsed.version === 'string') {
          remoteManifest = parsed;
          sawNotFound = false;
        }
      }
    } catch {
      // fall through to API contents below
    }
    for (const filePath of channel === 'preview' || remoteManifest ? [] : ['public/version.json', 'version.json', 'package.json']) {
      try {
        const manifestRes = await fetch(
          `https://api.github.com/repos/${repoTarget}/contents/${filePath}`,
          { headers: directHeaders, cache: 'no-store' }
        );
        if (manifestRes.ok) {
          const body = (await manifestRes.json()) as { content?: string };
          if (body?.content) {
            const cleanBase64 = body.content.replace(/\s/g, '');
            let rawStr = '';
            if (typeof Buffer !== 'undefined') {
              rawStr = Buffer.from(cleanBase64, 'base64').toString('utf-8');
            } else if (typeof atob === 'function') {
              const bin = atob(cleanBase64);
              const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
              rawStr = new TextDecoder('utf-8').decode(bytes);
            }
            const parsed = JSON.parse(rawStr) as LocalVersionJson;
            if (parsed && typeof parsed.version === 'string') {
              remoteManifest = parsed;
              sawNotFound = false;
              break;
            }
          }
        }
      } catch {
        // continue checking fallback manifest paths
      }
    }

    if (releaseData || (channel === 'stable' && remoteManifest)) {
      const tagStr =
        typeof releaseData?.tag_name === 'string' ? releaseData.tag_name : '';
      const relName =
        typeof releaseData?.name === 'string' ? releaseData.name : '';
      const relBody =
        typeof releaseData?.body === 'string' ? releaseData.body : '';
      const relPublishedAt =
        typeof releaseData?.published_at === 'string'
          ? releaseData.published_at
          : '';
      const relUpdatedAt =
        typeof releaseData?.updated_at === 'string'
          ? releaseData.updated_at
          : '';
      const releaseAssetTimestamps = Array.isArray(releaseData?.assets)
        ? (releaseData.assets as Array<{ created_at?: string; updated_at?: string }>).flatMap(
            (asset) => [asset.updated_at, asset.created_at]
          )
        : [];

      const candidates = [
        extractSemverFromText(tagStr),
        extractSemverFromText(relName),
        channel === 'stable' ? extractSemverFromText(remoteManifest?.version) : '',
      ].filter(Boolean);

      const latestVersion =
        candidates.length > 0
          ? candidates.reduce(
              (max, c) => (compareSemver(max, c) > 0 ? c : max),
              candidates[0]
            )
          : currentVersion;

      const cmp = compareSemver(currentVersion, latestVersion);
      const newerSemver = cmp > 0;
      const isSameSemver = cmp === 0;
      const relPublishedTimestamp = pickNewestTimestamp(
        relUpdatedAt,
        relPublishedAt,
        ...releaseAssetTimestamps,
        remoteManifest?.publishedAt,
        remoteManifest?.publishedDate
      );
      const relDate = (relPublishedTimestamp || now.toISOString()).slice(0, 10);
      const dateComparison = comparePublishTimestamps(
        effectiveLocalPublishedDate,
        relPublishedTimestamp || relDate
      );
      const isNewerByDate = isSameSemver && dateComparison === 'remote_newer';

      let exeUrl = channelAssets.exe;
      let apkUrl = channelAssets.apk;
      let portableExeUrl = channelAssets.portableExe;
      let portableExeSizeBytes: number | undefined;
      let portableExeSha256: string | undefined;
      let exeSizeBytes: number | undefined;
      let apkSizeBytes: number | undefined;
      let exeAssetName: string | undefined;
      let apkAssetName: string | undefined;
      let exeSha256: string | undefined;
      let apkSha256: string | undefined;
      if (Array.isArray(releaseData?.assets)) {
        const assets = releaseData.assets as Array<{
          name?: string;
          browser_download_url?: string;
          size?: number;
          digest?: string;
          created_at?: string;
          updated_at?: string;
        }>;
        const exeAsset =
          assets.find(
            (a) =>
              a.name?.toLowerCase().includes('setup') &&
              a.name?.toLowerCase().endsWith('.exe')
          ) || assets.find((a) => a.name?.toLowerCase().endsWith('.exe'));
        const apkAsset = assets.find((a) =>
          a.name?.toLowerCase().endsWith('.apk')
        );
        const portableAsset = assets.find(
          (a) =>
            a.name?.toLowerCase().includes('portable') &&
            a.name?.toLowerCase().endsWith('.exe')
        );
        if (portableAsset?.browser_download_url) portableExeUrl = portableAsset.browser_download_url;
        if (typeof portableAsset?.size === 'number' && portableAsset.size > 0) portableExeSizeBytes = portableAsset.size;
        portableExeSha256 = parseGitHubAssetDigest(portableAsset?.digest);
        if (exeAsset?.browser_download_url) exeUrl = exeAsset.browser_download_url;
        if (apkAsset?.browser_download_url) apkUrl = apkAsset.browser_download_url;
        if (typeof exeAsset?.size === 'number' && exeAsset.size > 0) exeSizeBytes = exeAsset.size;
        if (typeof apkAsset?.size === 'number' && apkAsset.size > 0) apkSizeBytes = apkAsset.size;
        if (exeAsset?.name) exeAssetName = exeAsset.name;
        if (apkAsset?.name) apkAssetName = apkAsset.name;
        exeSha256 = parseGitHubAssetDigest(exeAsset?.digest);
        apkSha256 = parseGitHubAssetDigest(apkAsset?.digest);
      }

      const releaseTitle = newerSemver
        ? remoteManifest?.releaseTitle || relName || `تحديث جديد متاح (v${latestVersion})`
        : isNewerByDate
        ? relName || `يتوفر بناء أحدث بنفس الإصدار (v${latestVersion})`
        : cmp < 0
        ? `نسختك الحالية (v${currentVersion}) أحدث من مستودع GitHub (v${latestVersion})`
        : isSameSemver
        ? `البرنامج محدث ومطابق لمستودع GitHub (v${currentVersion})`
        : `أنت تستخدم الإصدار (v${currentVersion})`;

      const releaseNotes = newerSemver
        ? remoteManifest?.releaseNotes ||
          relBody ||
          'يتوفر تحديث جديد جاهز للتحميل والتثبيت داخل البرنامج.'
        : isNewerByDate
        ? relBody || `تم نشر بناء أحدث للإصدار بتاريخ ${relDate}.`
        : cmp < 0
        ? `الإصدار المتاح على GitHub حالياً هو v${latestVersion} بتاريخ ${relDate}. نسختك الحالية أحدث ولا يوجد تحديث أرفع.`
        : `الإصدار وتاريخ النشر (${relDate}) متطابقان مع مستودع GitHub ولا يوجد إصدار أحدث.`;

      const isSkipped = isVersionSkipped(latestVersion);
      const hasUpdate = (newerSemver || isNewerByDate) && !isSkipped;

      return {
        currentVersion,
        latestVersion,
        hasUpdate,
        isSkippedVersion: isSkipped && (newerSemver || isNewerByDate),
        ...(hasUpdate ? { updateReason: isNewerByDate ? 'newer_publish_date' as const : 'newer_version' as const } : {}),
        releaseTitle,
        releaseNotes,
        exeDownloadUrl: exeUrl,
        apkDownloadUrl: apkUrl,
        portableExeDownloadUrl: portableExeUrl,
        ...(portableExeSizeBytes !== undefined ? { portableExeSizeBytes } : {}),
        ...(portableExeSha256 ? { portableExeSha256 } : {}),
        ...(exeSizeBytes !== undefined ? { exeSizeBytes } : {}),
        ...(apkSizeBytes !== undefined ? { apkSizeBytes } : {}),
        ...(exeAssetName ? { exeAssetName } : {}),
        ...(apkAssetName ? { apkAssetName } : {}),
        ...(exeSha256 ? { exeSha256 } : {}),
        ...(apkSha256 ? { apkSha256 } : {}),
        publishedDate: relDate,
        publishedAt: relPublishedTimestamp || undefined,
        localPublishedDate: effectiveLocalPublishedDate || undefined,
        dateComparison,
        checkedAt,
        source: 'github',
        channel,
        isPrerelease: releaseData?.prerelease === true,
      };
    }

    if (sawNotFound && channel === 'preview') {
      return {
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseTitle: 'لا يوجد إصدار معاينة منشور حالياً',
        releaseNotes: 'ستظهر تحديثات المعاينة هنا فور نشر إصدار تجريبي جديد.',
        exeDownloadUrl: channelAssets.exe,
        apkDownloadUrl: channelAssets.apk,
        publishedDate: now.toISOString().slice(0, 10),
        checkedAt,
        source: 'github',
        channel,
        isPrerelease: false,
      };
    }

    if (sawNotFound) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseTitle: 'تعذر الوصول إلى التحديثات التلقائية',
        releaseNotes:
          'لا توجد إصدارات منشورة متاحة للتحميل المباشر حالياً.',
        exeDownloadUrl: channelAssets.exe,
        apkDownloadUrl: channelAssets.apk,
        publishedDate: now.toISOString().slice(0, 10),
        checkedAt,
        source: 'github_private_or_not_found',
      };
    }
  } catch {
    // Network or rate-limit fallback
  }

  // 4) Graceful fallback: a proxy "no update" answer that direct GitHub
  // verification could neither confirm nor refute, then offline defaults.
  if (proxyNoUpdateResult) return proxyNoUpdateResult;
  if (channel === 'preview') {
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseTitle: 'تعذر فحص إصدارات المعاينة',
      releaseNotes: 'تعذر الاتصال بصفحة إصدارات المعاينة. أعد المحاولة عند توفر اتصال بالإنترنت.',
      exeDownloadUrl: channelAssets.exe,
      apkDownloadUrl: channelAssets.apk,
      publishedDate: now.toISOString().slice(0, 10),
      checkedAt,
      source: 'offline',
      channel,
      isPrerelease: false,
    };
  }
  return {
    currentVersion,
    latestVersion: extractSemverFromText(localVersionMeta?.version) || currentVersion,
    hasUpdate: false,
    releaseTitle: localVersionMeta?.releaseTitle || `إصدار ${currentVersion}`,
    releaseNotes:
      localVersionMeta?.releaseNotes || 'أنت تستخدم أحدث إصدار معتمد ومستقر للنظام.',
    exeDownloadUrl: pinnedAssetUrl(localVersionMeta?.exeDownloadUrl, channelAssets.exe),
    apkDownloadUrl: pinnedAssetUrl(localVersionMeta?.apkDownloadUrl, channelAssets.apk),
    publishedDate: localVersionMeta?.publishedDate || now.toISOString().slice(0, 10),
    checkedAt,
    source: 'offline',
  };
}

export const SESSION_UPDATED_TOAST_KEY = 'balaghat_in_app_updated_version_v1';
export const STORAGE_LAST_APPLIED_GITHUB_VERSION_KEY =
  'balaghat_last_applied_github_version_v1';

export interface InAppUpdateProgress {
  percent: number;
  message: string;
  receivedBytes?: number;
  totalBytes?: number;
  speedBytesPerSec?: number;
  etaSeconds?: number | null;
  stage?: 'checking' | 'downloading' | 'verifying' | 'installing' | 'paused' | 'done';
}

export interface InAppUpdateOutcome {
  ok: boolean;
  mode: 'electron_installer' | 'web_reload' | 'already_latest' | 'error';
  updatedVersion?: string;
  updatedPublishedAt?: string;
  downloadedFilesCount?: number;
  message: string;
}

export interface PerformInAppUpdateOptions {
  onNotifyVersion?: (payload: VersionNotificationPayload) => void | Promise<void>;
  confirmBeforeProceed?: (formattedTargetVersion: string) => boolean | Promise<boolean>;
  signal?: AbortSignal;
}

export const SKIPPED_VERSION_STORAGE_KEY = 'balaghat_skipped_version_v1';

export function clearSkippedAppUpdateVersion(): void {
  removeStorageItem(SKIPPED_VERSION_STORAGE_KEY);
}

export function skipAppUpdateVersion(version: string): void {
  try {
    const clean = extractSemver(version) || version;
    if (clean) {
      setStorageItem(SKIPPED_VERSION_STORAGE_KEY, clean);
    }
  } catch {
    // ignore
  }
}

let activeApkDownload: ResumableApkDownload | null = null;
function setActiveApkDownload(dl: ResumableApkDownload | null) { activeApkDownload = dl; }
/** Pause/resume the in-flight Android update download (partial bytes kept). */
export function pauseActiveUpdateDownload(): boolean {
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  if (win?.electronPlatform?.pauseInAppUpdate) { void win.electronPlatform.pauseInAppUpdate(); return true; }
  if (activeApkDownload) { activeApkDownload.pause(); return true; }
  return false;
}
export function resumeActiveUpdateDownload(): boolean {
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  if (win?.electronPlatform?.resumeInAppUpdate) { void win.electronPlatform.resumeInAppUpdate(); return true; }
  if (activeApkDownload) { void activeApkDownload.resume(); return true; }
  return false;
}
export function canPauseUpdateDownload(): boolean {
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  return Boolean(win?.electronPlatform?.pauseInAppUpdate || activeApkDownload);
}

export async function performInAppUpdate(
  updateInfo: AppUpdateCheckResult | null,
  onProgress?: (progress: InAppUpdateProgress) => void,
  options?: PerformInAppUpdateOptions
): Promise<InAppUpdateOutcome> {
  const report = (percent: number, message: string) => {
    onProgress?.({ percent, message });
  };

  try {
    const currentVer =
      extractSemver(updateInfo?.currentVersion) ||
      extractSemver(CURRENT_APP_VERSION) ||
      CURRENT_APP_VERSION;
    let targetVer =
      extractSemver(updateInfo?.latestVersion) || currentVer;
    const channel: UpdateChannel = updateInfo?.channel || getUpdateChannelPreference();
    const channelAssets = getPinnedUpdateAssetUrls(channel);

    const isStaticOrigin =
      typeof window !== 'undefined' &&
      (window.location?.protocol === 'file:' ||
        window.location?.protocol === 'capacitor:' ||
        window.location?.protocol === 'ionic:');

    const isCapacitorNative =
      typeof window !== 'undefined' &&
      (window.location?.protocol === 'capacitor:' ||
        window.location?.protocol === 'ionic:' ||
        Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()));

    const localEffectivePublishedTs =
      (updateInfo?.localPublishedDate || '').trim() ||
      getEffectiveLocalPublishedTimestamp(currentVer, null) ||
      undefined;

    report(10, 'جاري التحقق من رقم الإصدار وتاريخ النشر داخل المستودع (version.json)...');

    // 1) التحقق الصريح من ملف version.json والـ Release في المستودع المثبت على GitHub قبل التحميل
    const verification = await verifyVersionAgainstRemote({
      currentVersion: currentVer,
      localPublishedDate: localEffectivePublishedTs,
      channel,
    });

    // Re-verification may only raise the target, never lower it below the
    // version the update window already verified. The cloud proxy can
    // answer ok with the caller's own version when its GitHub API access
    // is rate-limited (seen live 2026-12-18: latestVersion 2.0.47 while
    // GitHub had 2.0.48), and trusting that cancelled the install with a
    // false "already up to date" on every platform.
    const verifiedVer =
      extractSemver(verification.remoteManifest?.version) ||
      (verification.status !== 'fetch_failed'
        ? extractSemver(verification.remoteVersion)
        : '');
    if (verifiedVer && compareSemver(targetVer, verifiedVer) > 0) {
      targetVer = verifiedVer;
    }

    const remoteEffectivePublishedTs =
      pickNewestTimestamp(
        verification.remoteManifest?.publishedAt,
        verification.remoteManifest?.publishedDate,
        verification.remotePublishedDate,
        updateInfo?.publishedAt,
        updateInfo?.publishedDate
      ) || undefined;

    const formattedTarget = formatVersion(targetVer);
    const formattedCurrent = formatVersion(currentVer);
    const semverCmp = compareSemver(currentVer, targetVer);
    const dateEval = evaluateUpdateAvailability({
      currentVersion: currentVer,
      remoteVersion: targetVer,
      localPublishedAt: localEffectivePublishedTs,
      remotePublishedAt: remoteEffectivePublishedTs,
    });
    const allowSameVersionByDate =
      semverCmp === 0 &&
      (verification.isNewerByDate ||
        dateEval.reason === 'newer_publish_date' ||
        updateInfo?.dateComparison === 'remote_newer' ||
        updateInfo?.updateReason === 'newer_publish_date');

    // تجنب تحميل نفس الإصدار فقط إذا لم يكن تاريخ النشر أحدث
    if (semverCmp < 0 || (semverCmp === 0 && !allowSameVersionByDate)) {
      report(100, `البرنامج محدث بالفعل بالإصدار (${formattedCurrent}) — لا يوجد إصدار أو تاريخ نشر أحدث.`);
      return {
        ok: true,
        mode: 'already_latest',
        updatedVersion: currentVer,
        downloadedFilesCount: 0,
        message: `أنت تمتلك أحدث إصدار بالفعل (${formattedCurrent}) — لم يتم بدء التحميل لأن المستودع لا يحتوي على إصدار أو تاريخ نشر أحدث من نسختك الحالية.`,
      };
    }

    // 2) آلية التحقق من إشعار المستخدم برقم الإصدار المحدد (مثل v1.2.7) قبل بدء التحميل
    const notificationPayload = notifyUserOfUpdateVersion({
      newVersion: targetVer,
      currentVersion: currentVer,
      releaseTitle: verification.remoteManifest?.releaseTitle || updateInfo?.releaseTitle,
      releaseNotes: verification.remoteManifest?.releaseNotes || updateInfo?.releaseNotes,
    });

    const remoteDateLabel = remoteEffectivePublishedTs
      ? remoteEffectivePublishedTs.slice(0, 10)
      : '';
    report(
      20,
      allowSameVersionByDate
        ? `تم التحقق: يتوفر بناء أحدث للإصدار (${formattedTarget})${remoteDateLabel ? ` بتاريخ ${remoteDateLabel}` : ''} — جاري التحميل والتثبيت...`
        : `تم التحقق: يتوفر إصدار جديد (${formattedTarget}) وسيتم تثبيته بدلاً من (${formattedCurrent})...`
    );

    if (typeof options?.onNotifyVersion === 'function') {
      await options.onNotifyVersion(notificationPayload);
    }

    if (options?.signal?.aborted) {
      return {
        ok: true,
        mode: 'already_latest',
        updatedVersion: currentVer,
        downloadedFilesCount: 0,
        message: `تم إلغاء التحديث (${formattedTarget}) بناءً على طلب المستخدم.`,
      };
    }

    if (typeof options?.confirmBeforeProceed === 'function') {
      const shouldProceed = await options.confirmBeforeProceed(formattedTarget);
      if (!shouldProceed) {
        report(100, `تم إيقاف التحديث (${formattedTarget}) بناءً على رغبة المستخدم.`);
        return {
          ok: true,
          mode: 'already_latest',
          updatedVersion: currentVer,
          downloadedFilesCount: 0,
          message: `تم إلغاء تثبيت التحديث (${formattedTarget}) بناءً على رغبة المستخدم.`,
        };
      }
    }

    const appliedTimestamp = remoteEffectivePublishedTs || new Date().toISOString();

    if (isCapacitorNative) {
      const apkUrl = pinnedAssetUrl(updateInfo?.apkDownloadUrl, channelAssets.apk);
      report(25, `على أندرويد: تنزيل قابل للاستئناف لحزمة (${formattedTarget}) — يناسب الإنترنت البطيء...`);
      const dl = new ResumableApkDownload(apkUrl, (p) => {
        const mb = (n: number) => (n / 1048576).toFixed(1);
        onProgress?.({
          percent: Math.max(0, p.percent),
          message: p.message || `تنزيل التحديث ${mb(p.receivedBytes)}/${mb(p.totalBytes)}MB · ${(p.speedBytesPerSec / 1024).toFixed(0)}KB/s${p.etaSeconds != null ? ` · متبقي ~${p.etaSeconds}ث` : ''}`,
          receivedBytes: p.receivedBytes, totalBytes: p.totalBytes,
          speedBytesPerSec: p.speedBytesPerSec, etaSeconds: p.etaSeconds,
          stage: p.percent >= 100 ? 'done' : 'downloading',
        });
      });
      dl.expectedSizeBytes = updateInfo?.apkSizeBytes;
      dl.expectedSha256 = updateInfo?.apkSha256;
      setActiveApkDownload(dl);
      const outcome = await dl.run().finally(() => setActiveApkDownload(null));
      if (!outcome.ok) {
        return { ok: false, mode: 'error', message: outcome.message === 'paused' ? 'تم إيقاف التنزيل مؤقتاً — الجزء المنزّل محفوظ وسيُستكمل.' : `تعذر تنزيل التحديث: ${outcome.message}` };
      }
      saveInstalledPublishedTimestamp(targetVer, appliedTimestamp);
      report(100, `اكتمل التنزيل — ثبّت الحزمة فوق الإصدار السابق دون فقدان البيانات.`);
      return { ok: true, mode: 'web_reload', updatedVersion: targetVer, updatedPublishedAt: appliedTimestamp, downloadedFilesCount: 1, message: `تم تنزيل تحديث أندرويد (${formattedTarget}) بنجاح.` };
    }

    const win =
      typeof window !== 'undefined'
        ? (window as unknown as {
            electronPlatform?: {
              isElectron?: boolean;
              installInAppUpdate?: (payload: {
                downloadUrl?: string;
                expectedSizeBytes?: number;
                expectedSha256?: string;
                portableDownloadUrl?: string;
                portableExpectedSizeBytes?: number;
                portableExpectedSha256?: string;
              }) => Promise<{ ok: boolean; mode?: string; error?: string }>;
              onInAppUpdateProgress?: (
                cb: (p: InAppUpdateProgress) => void
              ) => () => void;
            };
          })
        : undefined;

    if (win?.electronPlatform?.isElectron && win.electronPlatform.installInAppUpdate) {
      const unsubscribe = win.electronPlatform.onInAppUpdateProgress?.((p) => {
        onProgress?.({ ...p, stage: p.percent >= 100 ? 'installing' : 'downloading' });
      });
      try {
        report(25, `جاري تحميل التحديث للإصدار (${formattedTarget}) وتجهيزه داخل البرنامج...`);
        const res = await win.electronPlatform.installInAppUpdate({
          downloadUrl: pinnedAssetUrl(updateInfo?.exeDownloadUrl, channelAssets.exe),
          expectedSizeBytes: updateInfo?.exeSizeBytes,
          expectedSha256: updateInfo?.exeSha256,
          portableDownloadUrl: pinnedAssetUrl(updateInfo?.portableExeDownloadUrl, channelAssets.portableExe),
          portableExpectedSizeBytes: updateInfo?.portableExeSizeBytes,
          portableExpectedSha256: updateInfo?.portableExeSha256,
        });
        if (!res?.ok) {
          return {
            ok: false,
            mode: 'error',
            message: res?.error || 'تعذر تثبيت التحديث داخل البرنامج.',
          };
        }
        saveInstalledPublishedTimestamp(targetVer, appliedTimestamp);
        return {
          ok: true,
          mode: 'electron_installer',
          updatedVersion: targetVer,
          updatedPublishedAt: appliedTimestamp,
          downloadedFilesCount: 1,
          message:
            res.mode === 'reloaded'
              ? `تم تحديث واجهة البرنامج بنجاح إلى الإصدار (${formattedTarget}).`
              : `تم تنزيل التحديث (${formattedTarget}) بنجاح وجاري إعادة تشغيل البرنامج لتثبيته...`,
        };
      } finally {
        unsubscribe?.();
      }
    }

    report(25, `جاري تحميل ملفات التحديث ${formattedTarget} من مستودع GitHub...`);

    let downloadedFilesCount = 0;

    if (!isStaticOrigin) {
      try {
        const dlParams = new URLSearchParams({ targetVersion: targetVer });

        const dlRes = await fetch(
          `/api/github-download-files?${dlParams.toString()}`,
          { cache: 'no-store', signal: options?.signal }
        );
        if (dlRes.ok) {
          const dlJson = (await dlRes.json()) as {
            ok?: boolean;
            downloadedFiles?: Array<{ path: string; size: number }>;
          };
          if (Array.isArray(dlJson.downloadedFiles)) {
            downloadedFilesCount = dlJson.downloadedFiles.length;
          }
        }
      } catch {
        if (options?.signal?.aborted) {
          return {
            ok: true,
            mode: 'already_latest',
            updatedVersion: currentVer,
            downloadedFilesCount: 0,
            message: `تم إلغاء التحديث (${formattedTarget}) قبل التثبيت.`,
          };
        }
        // continue with browser asset/cache refresh
      }
    } else {
      try {
        const repoTarget = LOCKED_UPDATE_REPO;
        const ghHeaders: Record<string, string> = { Accept: 'application/vnd.github.v3+json' };
        const ghFiles = await Promise.all([
          fetch(`https://api.github.com/repos/${repoTarget}/contents/public/version.json`, {
            headers: ghHeaders,
            signal: options?.signal,
          }),
          fetch(`https://api.github.com/repos/${repoTarget}/contents/package.json`, {
            headers: ghHeaders,
            signal: options?.signal,
          }),
        ]);
        downloadedFilesCount = ghFiles.filter((r) => r.ok).length;
      } catch {
        if (options?.signal?.aborted) {
          return {
            ok: true,
            mode: 'already_latest',
            updatedVersion: currentVer,
            downloadedFilesCount: 0,
            message: `تم إلغاء التحديث (${formattedTarget}) قبل التثبيت.`,
          };
        }
        // ignore static network error
      }
    }

    if (options?.signal?.aborted) {
      return {
        ok: true,
        mode: 'already_latest',
        updatedVersion: currentVer,
        downloadedFilesCount: 0,
        message: `تم إلغاء التحديث (${formattedTarget}) بناءً على رغبة المستخدم.`,
      };
    }

    report(50, `جاري تحديث حزمة التطبيق والخدمة الخلفية للإصدار ${formattedTarget}...`);

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((reg) => reg.update().catch(() => undefined)));
      } catch {
        // ignore service worker update errors
      }
    }

    // نسخة احتياطية من بيانات المستخدم قبل أي تنظيف/إعادة تشغيل للتحديث:
    // التحديث يمسح Cache Storage فقط ولا يمس localStorage/IndexedDB
    try {
      createPreUpgradeBackup(currentVer, targetVer);
    } catch {
      // ignore backup errors; user data itself is never cleared here
    }

    report(70, 'جاري تنظيف الملفات المؤقتة وتحديث النسخة المحلية...');

    if (typeof caches !== 'undefined') {
      try {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map((key) => caches.delete(key)));
      } catch {
        // ignore cache storage errors
      }
    }

    try {
      await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      await fetch(`./?t=${Date.now()}`, { cache: 'no-store' });
    } catch {
      // offline or bundled static mode: proceed with reload
    }

    if (options?.signal?.aborted) {
      return {
        ok: true,
        mode: 'already_latest',
        updatedVersion: currentVer,
        downloadedFilesCount: 0,
        message: `تم إلغاء التحديث (${formattedTarget}) بناءً على رغبة المستخدم.`,
      };
    }

    report(95, `اكتمل تحميل التحديث ${formattedTarget}! جاري إعادة تشغيل البرنامج...`);

    try {
      saveInstalledPublishedTimestamp(targetVer, appliedTimestamp);
      sessionStorage.setItem(SESSION_UPDATED_TOAST_KEY, targetVer);
      localStorage.setItem(STORAGE_LAST_APPLIED_GITHUB_VERSION_KEY, targetVer);
    } catch {
      // ignore storage errors
    }

    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      setTimeout(() => {
        window.location.reload();
      }, 350);
    }

    return {
      ok: true,
      mode: 'web_reload',
      updatedVersion: targetVer,
      updatedPublishedAt: appliedTimestamp,
      downloadedFilesCount,
      message: allowSameVersionByDate
        ? `تم تحميل وتثبيت التحديث الأحدث للإصدار (${formattedTarget})${remoteDateLabel ? ` بتاريخ ${remoteDateLabel}` : ''} بنجاح.`
        : `تم تحميل ملفات التحديث وتثبيت الإصدار الجديد (${formattedTarget}) بنجاح بدلاً من (${formattedCurrent}).`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'error',
      message:
        err instanceof Error ? err.message : 'حدث خطأ أثناء التحديث داخل البرنامج.',
    };
  }
}
