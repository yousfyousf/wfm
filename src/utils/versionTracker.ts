/**
 * versionTracker.ts
 * 
 * Utility for tracking application version and verifying against remote version.json on GitHub.
 */

import { getJsonFromBackendEndpoints } from './telemetrySync';

export const CURRENT_APP_VERSION = '2.0.97';
export const LOCKED_UPDATE_REPO = 'yousfyousf/wfm';
export const STORAGE_INSTALLED_PUBLISHED_AT_KEY = 'balaghat_installed_published_at_v1';
export const STORAGE_UPDATE_CHANNEL_KEY = 'balaghat_update_channel_v1';
export type UpdateChannel = 'stable' | 'preview';

export function getUpdateChannelPreference(): UpdateChannel {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_UPDATE_CHANNEL_KEY) === 'preview'
      ? 'preview'
      : 'stable';
  } catch {
    return 'stable';
  }
}

export function saveUpdateChannelPreference(channel: UpdateChannel): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_UPDATE_CHANNEL_KEY, channel === 'preview' ? 'preview' : 'stable');
    }
  } catch {
    // ignore storage errors
  }
}

export type PublishDateComparison = 'remote_newer' | 'same' | 'local_newer';

export interface VersionManifest {
  version: string;
  releaseTitle?: string;
  releaseNotes?: string;
  exeDownloadUrl?: string;
  apkDownloadUrl?: string;
  publishedDate?: string;
  publishedAt?: string;
  gitCommit?: string;
  buildCount?: number;
  releaseTag?: string;
  channel?: UpdateChannel;
  isPrerelease?: boolean;
}

export interface VersionVerificationResult {
  isNewer: boolean;
  isNewerByDate?: boolean;
  dateComparison?: PublishDateComparison;
  localPublishedDate?: string;
  remotePublishedDate?: string;
  currentVersion: string;
  remoteVersion: string;
  formattedTargetVersion: string;
  formattedCurrentVersion: string;
  remoteManifest: VersionManifest | null;
  status: 'update_available' | 'already_latest' | 'fetch_failed';
}

export interface VersionNotificationPayload {
  newVersion: string;
  formattedNewVersion: string;
  currentVersion: string;
  formattedCurrentVersion: string;
  releaseTitle?: string;
  releaseNotes?: string;
}

/**
 * Returns the active codebase version string (e.g. '2.0.0').
 */
export function getCurrentVersion(): string {
  return extractSemver(CURRENT_APP_VERSION) || CURRENT_APP_VERSION;
}

/**
 * Normalizes and formats a version string with a 'v' prefix (e.g. '2.0.0' -> 'v2.0.0').
 */
export function formatVersion(version?: string): string {
  const clean = extractSemver(version);
  return clean ? `v${clean}` : version ? (version.startsWith('v') ? version : `v${version}`) : `v${CURRENT_APP_VERSION}`;
}

/**
 * Robustly extracts semver numbers (major.minor.patch[.build]) from arbitrary strings or tags.
 */
export function extractSemver(text?: string): string {
  if (!text || typeof text !== 'string') return '';
  const match = text.match(/(\d+\.\d+(?:\.\d+)?(?:\.\d+)?)/);
  return match ? match[1] : '';
}

/**
 * Compares two semantic version strings.
 * Returns:
 *   > 0 if v2 is newer than v1 (upgrade available)
 *   < 0 if v1 is newer than v2
 *   0 if both are identical
 */
export function compareVersions(v1: string, v2: string): number {
  const parseParts = (v: string): number[] => {
    const clean = extractSemver(v);
    if (!clean) return [0, 0, 0];
    return clean.split('.').map((p) => {
      const num = parseInt(p, 10);
      return Number.isNaN(num) ? 0 : num;
    });
  };

  const p1 = parseParts(v1);
  const p2 = parseParts(v2);
  const maxLen = Math.max(p1.length, p2.length, 3);

  while (p1.length < maxLen) p1.push(0);
  while (p2.length < maxLen) p2.push(0);

  for (let i = 0; i < maxLen; i++) {
    if (p2[i] > p1[i]) return 1;
    if (p2[i] < p1[i]) return -1;
  }
  return 0;
}

/**
 * Checks whether remoteVersion is strictly newer than currentVersion.
 */
export function isNewerVersion(currentVer: string, remoteVer: string): boolean {
  return compareVersions(currentVer, remoteVer) > 0;
}

export interface ParsedReleaseTimestamp {
  raw: string;
  dateOnly: string;
  hasTime: boolean;
  ms: number;
}

/**
 * Safely parses ISO timestamps ('2026-12-13T15:30:00Z') or YYYY-MM-DD dates ('2026-12-13').
 */
export function parseReleaseTimestamp(value?: string | null): ParsedReleaseTimestamp | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const dateOnlyMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnlyMatch) {
    const ms = Date.parse(`${dateOnlyMatch[1]}T00:00:00Z`);
    if (Number.isNaN(ms)) return null;
    return {
      raw: dateOnlyMatch[1],
      dateOnly: dateOnlyMatch[1],
      hasTime: false,
      ms,
    };
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) return null;
  const dateOnly = new Date(parsedMs).toISOString().slice(0, 10);
  const hasTime = /[T ]\d{2}:\d{2}/.test(trimmed);
  return {
    raw: trimmed,
    dateOnly,
    hasTime,
    ms: parsedMs,
  };
}

/**
 * Selects the newest valid timestamp among candidate ISO / YYYY-MM-DD strings.
 */
export function pickNewestTimestamp(...values: Array<string | undefined | null>): string {
  let best: ParsedReleaseTimestamp | null = null;
  for (const val of values) {
    const parsed = parseReleaseTimestamp(val);
    if (!parsed) continue;
    if (!best) {
      best = parsed;
      continue;
    }
    if (parsed.dateOnly > best.dateOnly) {
      best = parsed;
    } else if (parsed.dateOnly === best.dateOnly) {
      if (parsed.hasTime && (!best.hasTime || parsed.ms > best.ms)) {
        best = parsed;
      }
    }
  }
  return best ? best.raw : '';
}

function isTrustedPreviewAssetUrl(rawUrl: unknown, repo: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'github.com') {
      return parsed.pathname.toLowerCase().startsWith(`/${repo.toLowerCase()}/releases/download/`);
    }
    return host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com';
  } catch {
    return false;
  }
}

/**
 * Selects the newest published preview release that has usable Windows and
 * Android installers. Incomplete/draft entries must never advertise a build.
 */
export function selectLatestCompletePreviewRelease(
  releases: unknown,
  repo = LOCKED_UPDATE_REPO
): Record<string, unknown> | null {
  if (!Array.isArray(releases)) return null;
  const candidates = releases.flatMap((raw, index) => {
    if (!raw || typeof raw !== 'object') return [];
    const release = raw as Record<string, unknown>;
    const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
    const name = typeof release.name === 'string' ? release.name : '';
    const version = extractSemver(tag) || extractSemver(name);
    const publishedAt = typeof release.published_at === 'string' ? release.published_at : '';
    const assets = Array.isArray(release.assets)
      ? (release.assets as Array<Record<string, unknown>>)
      : [];
    const setup = assets.find((asset) => /setup.*\.exe$/i.test(String(asset.name || '')));
    const apk = assets.find((asset) => /\.apk$/i.test(String(asset.name || '')));
    const hasUsableAsset = (asset: Record<string, unknown> | undefined) =>
      Boolean(
        asset &&
        typeof asset.size === 'number' && Number.isFinite(asset.size) && asset.size > 0 &&
        isTrustedPreviewAssetUrl(asset.browser_download_url, repo)
      );
    if (
      release.prerelease !== true ||
      release.draft !== false ||
      !version ||
      !parseReleaseTimestamp(publishedAt) ||
      !hasUsableAsset(setup) ||
      !hasUsableAsset(apk)
    ) return [];
    const assetTimestamps = assets.flatMap((asset) => [
      typeof asset.updated_at === 'string' ? asset.updated_at : undefined,
      typeof asset.created_at === 'string' ? asset.created_at : undefined,
    ]);
    const newestTimestamp = pickNewestTimestamp(
      typeof release.updated_at === 'string' ? release.updated_at : undefined,
      publishedAt,
      ...assetTimestamps
    );
    return [{ release, version, index, timestampMs: parseReleaseTimestamp(newestTimestamp)?.ms || 0 }];
  });
  candidates.sort((a, b) => {
    const versionOrder = compareVersions(a.version, b.version);
    if (versionOrder !== 0) return versionOrder;
    if (a.timestampMs !== b.timestampMs) return b.timestampMs - a.timestampMs;
    return a.index - b.index;
  });
  return candidates[0]?.release || null;
}

/**
 * Compares local and remote publish/update timestamps safely.
 * - If both have time precision, compares full epoch milliseconds (with 1s tolerance).
 * - If one is date-only (YYYY-MM-DD), compares calendar dates so a same-day initial build
 *   with 'YYYY-MM-DD' vs 'YYYY-MM-DDTHH:MM:SSZ' does not loop falsely, while any later
 *   date immediately returns 'remote_newer'.
 */
export function comparePublishTimestamps(
  localTimestamp?: string | null,
  remoteTimestamp?: string | null
): PublishDateComparison | undefined {
  const localParsed = parseReleaseTimestamp(localTimestamp);
  const remoteParsed = parseReleaseTimestamp(remoteTimestamp);
  if (!localParsed || !remoteParsed) return undefined;

  if (localParsed.hasTime && remoteParsed.hasTime) {
    if (remoteParsed.ms - localParsed.ms > 1000) return 'remote_newer';
    if (localParsed.ms - remoteParsed.ms > 1000) return 'local_newer';
    return 'same';
  }

  if (remoteParsed.dateOnly > localParsed.dateOnly) return 'remote_newer';
  if (remoteParsed.dateOnly < localParsed.dateOnly) return 'local_newer';
  return 'same';
}

export interface UpdateAvailabilityEvaluation {
  hasUpdate: boolean;
  reason: 'newer_version' | 'newer_publish_date' | 'up_to_date' | 'local_ahead';
  dateComparison?: PublishDateComparison;
}

/**
 * Evaluates update availability using semantic version + publish timestamp:
 * - Higher remote version -> update available
 * - Same version + newer remote publish/update timestamp -> update available
 * - Older remote version -> never triggers update
 */
export function evaluateUpdateAvailability(params: {
  currentVersion: string;
  remoteVersion: string;
  localPublishedAt?: string | null;
  remotePublishedAt?: string | null;
}): UpdateAvailabilityEvaluation {
  const cmp = compareVersions(params.currentVersion, params.remoteVersion);
  const dateComparison = comparePublishTimestamps(
    params.localPublishedAt,
    params.remotePublishedAt
  );

  if (cmp > 0) {
    return { hasUpdate: true, reason: 'newer_version', dateComparison };
  }
  if (cmp < 0) {
    return { hasUpdate: false, reason: 'local_ahead', dateComparison };
  }
  if (dateComparison === 'remote_newer') {
    return { hasUpdate: true, reason: 'newer_publish_date', dateComparison };
  }
  return { hasUpdate: false, reason: 'up_to_date', dateComparison };
}

interface StoredInstalledTimestampRecord {
  version: string;
  publishedAt: string;
  recordedAt?: string;
}

/**
 * Loads the persisted publish/install timestamp for the installed app version.
 */
export function loadInstalledPublishedTimestamp(expectedVersion?: string): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    const raw = localStorage.getItem(STORAGE_INSTALLED_PUBLISHED_AT_KEY);
    if (!raw) return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as Partial<StoredInstalledTimestampRecord>;
      const storedVer = extractSemver(parsed.version || '');
      const cleanExpected = extractSemver(expectedVersion || '');
      if (cleanExpected && storedVer && compareVersions(storedVer, cleanExpected) !== 0) {
        return '';
      }
      return typeof parsed.publishedAt === 'string' ? parsed.publishedAt : '';
    }
    return trimmed;
  } catch {
    return '';
  }
}

/**
 * Saves the publish/install timestamp of the active version in localStorage
 * for accurate date-based update comparisons even if semver does not change.
 */
export function saveInstalledPublishedTimestamp(version: string, timestamp: string): void {
  if (typeof localStorage === 'undefined') return;
  const parsed = parseReleaseTimestamp(timestamp);
  if (!parsed) return;
  const cleanVer = extractSemver(version) || version || getCurrentVersion();
  try {
    const payload: StoredInstalledTimestampRecord = {
      version: cleanVer,
      publishedAt: parsed.raw,
      recordedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_INSTALLED_PUBLISHED_AT_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

/**
 * Resolves the effective local publish/install timestamp by taking the newest
 * between localStorage's recorded timestamp (for the active version) and ./version.json.
 */
export function getEffectiveLocalPublishedTimestamp(
  currentVersion: string,
  localManifest?: Pick<VersionManifest, 'version' | 'publishedDate' | 'publishedAt'> | null
): string {
  const storedTs = loadInstalledPublishedTimestamp(currentVersion);
  const manifestVer = extractSemver(localManifest?.version || '');
  const cleanCurrent = extractSemver(currentVersion) || currentVersion;
  const manifestMatches =
    !manifestVer || !cleanCurrent || compareVersions(manifestVer, cleanCurrent) === 0;
  const manifestTs = manifestMatches
    ? pickNewestTimestamp(localManifest?.publishedAt, localManifest?.publishedDate)
    : '';
  return pickNewestTimestamp(storedTs, manifestTs);
}

/**
 * Reads local version.json from public directory.
 */
export async function fetchLocalVersionManifest(): Promise<VersionManifest | null> {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as VersionManifest;
    if (data && typeof data.version === 'string') {
      return data;
    }
  } catch {
    // Network or static origin fallback
  }
  return null;
}

/**
 * Fetches remote version.json from the pinned GitHub repository (direct API or server proxy).
 */
export async function fetchRemoteVersionJson(options?: {
  currentVersion?: string;
  localPublishedDate?: string;
  channel?: UpdateChannel;
}): Promise<VersionManifest | null> {
  const repo = LOCKED_UPDATE_REPO;
  const channel: UpdateChannel = options?.channel === 'preview' ? 'preview' : 'stable';

  // 1) First attempt: Backend proxy endpoint via centralized resolver (/api/github-updates on Web, cloud HTTPS on EXE/APK)
  try {
    const qParams = new URLSearchParams();
    if (options?.currentVersion) qParams.set('currentVersion', options.currentVersion.trim());
    if (options?.localPublishedDate) {
      qParams.set('localPublishedDate', options.localPublishedDate.trim());
    }
    qParams.set('channel', channel);
    const querySuffix = qParams.toString() ? `?${qParams.toString()}` : '';
    const outcome = await getJsonFromBackendEndpoints<{
      ok?: boolean;
      latestVersion?: string;
      releaseTitle?: string;
      releaseNotes?: string;
      exeDownloadUrl?: string;
      apkDownloadUrl?: string;
      publishedDate?: string;
      publishedAt?: string;
      releaseTag?: string;
      channel?: UpdateChannel;
      isPrerelease?: boolean;
      hasUpdate?: boolean;
    }>(`/api/github-updates${querySuffix}`, {
      timeoutMs: 6_000,
    });
    const json = outcome.data;
    if (
      outcome.ok &&
      json?.ok !== false &&
      json?.latestVersion &&
      (channel !== 'preview' || (json.channel === 'preview' && json.isPrerelease === true))
    ) {
      // The cloud proxy can answer ok with the caller's own version when
      // its GitHub API access is rate-limited; that stale answer must not
      // cancel a known newer update. Only accept it when it is actually
      // newer (by version, or same version with a newer publish date).
      const proxyVer = extractSemver(json.latestVersion);
      const currentVer = extractSemver(options?.currentVersion || '');
      const proxyTs = pickNewestTimestamp(json.publishedAt, json.publishedDate);
      const acceptProxy =
        !currentVer ||
        compareVersions(currentVer, proxyVer) > 0 ||
        (compareVersions(currentVer, proxyVer) === 0 &&
          comparePublishTimestamps(options?.localPublishedDate, proxyTs) === 'remote_newer');
      if (acceptProxy) {
        return {
          version: json.latestVersion,
          releaseTitle: json.releaseTitle,
          releaseNotes: json.releaseNotes,
          exeDownloadUrl: json.exeDownloadUrl,
          apkDownloadUrl: json.apkDownloadUrl,
          publishedDate: json.publishedDate,
          publishedAt: json.publishedAt,
          releaseTag: json.releaseTag,
          channel: json.channel || channel,
          isPrerelease: json.isPrerelease,
        };
      }
    }
  } catch {
    // Fallback to direct GitHub API
  }

  if (channel === 'preview' && typeof fetch !== 'undefined') {
    try {
      const releasesRes = await fetch(
        `https://api.github.com/repos/${repo}/releases?per_page=30`,
        { headers: { Accept: 'application/vnd.github.v3+json' }, cache: 'no-store' }
      );
      if (!releasesRes.ok) return null;
      const releases = (await releasesRes.json()) as Array<Record<string, unknown>>;
      const release = selectLatestCompletePreviewRelease(releases, repo);
      if (!release) return null;
      const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
      const name = typeof release.name === 'string' ? release.name : tag;
      const version = extractSemver(tag) || extractSemver(name) || options?.currentVersion || '';
      const assets = Array.isArray(release.assets)
        ? (release.assets as Array<{
            name?: string;
            browser_download_url?: string;
            created_at?: string;
            updated_at?: string;
          }>)
        : [];
      const exe = assets.find((asset) => /setup.*\.exe$/i.test(asset.name || '')) || assets.find((asset) => /\.exe$/i.test(asset.name || ''));
      const apk = assets.find((asset) => /\.apk$/i.test(asset.name || ''));
      const publishedAt = pickNewestTimestamp(
        typeof release.updated_at === 'string' ? release.updated_at : undefined,
        typeof release.published_at === 'string' ? release.published_at : undefined,
        ...assets.flatMap((asset) => [asset.updated_at, asset.created_at])
      );
      return {
        version,
        releaseTitle: name,
        releaseNotes: typeof release.body === 'string' ? release.body : '',
        publishedDate: publishedAt ? publishedAt.slice(0, 10) : undefined,
        publishedAt: publishedAt || undefined,
        releaseTag: tag,
        channel: 'preview',
        isPrerelease: true,
        exeDownloadUrl: exe?.browser_download_url,
        apkDownloadUrl: apk?.browser_download_url,
      };
    } catch {
      return null;
    }
  }

  // 2) Raw manifest on the pinned repo: no GitHub API rate limit/auth.
  if (typeof fetch !== 'undefined') {
    try {
      const rawRes = await fetch(
        `https://raw.githubusercontent.com/${repo}/main/public/version.json`,
        { cache: 'no-store' }
      );
      if (rawRes.ok) {
        const parsed = (await rawRes.json()) as VersionManifest;
        if (parsed && typeof parsed.version === 'string') return parsed;
      }
    } catch {
      // fall through to API contents below
    }
  }

  // 3) Direct GitHub API contents endpoint: public/version.json and version.json
  if (typeof fetch !== 'undefined') {
    const ghHeaders: Record<string, string> = {
      Accept: 'application/vnd.github.v3+json',
    };

    const candidateUrls = [
      `https://api.github.com/repos/${repo}/contents/public/version.json`,
      `https://api.github.com/repos/${repo}/contents/version.json`,
    ];

    for (const url of candidateUrls) {
      try {
        const ghRes = await fetch(url, { headers: ghHeaders });
        if (ghRes.ok) {
          const body = (await ghRes.json()) as { content?: string };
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
            const parsed = JSON.parse(rawStr) as VersionManifest;
            if (parsed && typeof parsed.version === 'string') {
              return parsed;
            }
          }
        }
      } catch {
        // Continue to next candidate
      }
    }
  }

  return null;
}

/**
 * Verifies current version against remote version.json / releases on the pinned GitHub repository,
 * checking both semantic version and publish timestamp.
 */
export async function verifyVersionAgainstRemote(options?: {
  currentVersion?: string;
  localPublishedDate?: string;
  channel?: UpdateChannel;
}): Promise<VersionVerificationResult> {
  const currentVer = extractSemver(options?.currentVersion) || getCurrentVersion();
  const explicitLocalDate = (options?.localPublishedDate || '').trim();
  const effectiveLocalDate =
    explicitLocalDate || loadInstalledPublishedTimestamp(currentVer) || undefined;

  const manifest = await fetchRemoteVersionJson({
    currentVersion: currentVer,
    localPublishedDate: effectiveLocalDate,
    channel: options?.channel,
  });

  if (!manifest || !manifest.version) {
    return {
      isNewer: false,
      isNewerByDate: false,
      localPublishedDate: effectiveLocalDate,
      currentVersion: currentVer,
      remoteVersion: '',
      formattedTargetVersion: '',
      formattedCurrentVersion: formatVersion(currentVer),
      remoteManifest: null,
      status: 'fetch_failed',
    };
  }

  const remoteVer = extractSemver(manifest.version) || manifest.version;
  const remotePublishedTs = pickNewestTimestamp(manifest.publishedAt, manifest.publishedDate);
  const evalOutcome = evaluateUpdateAvailability({
    currentVersion: currentVer,
    remoteVersion: remoteVer,
    localPublishedAt: effectiveLocalDate,
    remotePublishedAt: remotePublishedTs,
  });

  return {
    isNewer: evalOutcome.hasUpdate,
    isNewerByDate: evalOutcome.reason === 'newer_publish_date',
    dateComparison: evalOutcome.dateComparison,
    localPublishedDate: effectiveLocalDate,
    remotePublishedDate: remotePublishedTs || undefined,
    currentVersion: currentVer,
    remoteVersion: remoteVer,
    formattedTargetVersion: formatVersion(remoteVer),
    formattedCurrentVersion: formatVersion(currentVer),
    remoteManifest: manifest,
    status: evalOutcome.hasUpdate ? 'update_available' : 'already_latest',
  };
}

/**
 * Notifies the user/UI of the specific update version available (e.g. v1.2.7) before proceeding.
 * Dispatches a custom DOM event 'balaghat:version-update-available' for listeners and returns payload.
 */
export function notifyUserOfUpdateVersion(payload: {
  newVersion: string;
  currentVersion: string;
  releaseTitle?: string;
  releaseNotes?: string;
}): VersionNotificationPayload {
  const formattedNew = formatVersion(payload.newVersion);
  const formattedCurrent = formatVersion(payload.currentVersion);

  const notificationData: VersionNotificationPayload = {
    newVersion: extractSemver(payload.newVersion) || payload.newVersion,
    formattedNewVersion: formattedNew,
    currentVersion: extractSemver(payload.currentVersion) || payload.currentVersion,
    formattedCurrentVersion: formattedCurrent,
    releaseTitle: payload.releaseTitle,
    releaseNotes: payload.releaseNotes,
  };

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      const event = new CustomEvent('balaghat:version-update-available', {
        detail: notificationData,
      });
      window.dispatchEvent(event);
    } catch {
      // Ignore event dispatch errors in restricted environments
    }
  }

  return notificationData;
}

/**
 * Tracks the current build count.
 */
export const buildCount = 2;
