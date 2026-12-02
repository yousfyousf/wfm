/**
 * versionTracker.ts
 * 
 * Utility for tracking application version and verifying against remote version.json on GitHub.
 */

export const CURRENT_APP_VERSION = '1.2.6';
export const LOCKED_UPDATE_REPO = 'yousfyousf/wfm';

export interface VersionManifest {
  version: string;
  releaseTitle?: string;
  releaseNotes?: string;
  exeDownloadUrl?: string;
  apkDownloadUrl?: string;
  publishedDate?: string;
  gitCommit?: string;
}

export interface VersionVerificationResult {
  isNewer: boolean;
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
 * Returns the active codebase version string (e.g. '1.2.6').
 */
export function getCurrentVersion(): string {
  return extractSemver(CURRENT_APP_VERSION) || CURRENT_APP_VERSION;
}

/**
 * Normalizes and formats a version string with a 'v' prefix (e.g. '1.2.7' -> 'v1.2.7').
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
 * Fetches remote version.json from GitHub repository (direct API or server proxy).
 */
export async function fetchRemoteVersionJson(options?: {
  repo?: string;
  token?: string;
  currentVersion?: string;
}): Promise<VersionManifest | null> {
  const repo = options?.repo?.trim() || LOCKED_UPDATE_REPO;
  const token = options?.token?.trim();

  // 1) First attempt: Local server proxy endpoint (/api/github-updates)
  const isStaticOrigin =
    typeof window !== 'undefined' &&
    (window.location?.protocol === 'file:' ||
      window.location?.protocol === 'capacitor:' ||
      window.location?.protocol === 'ionic:');

  if (!isStaticOrigin && typeof fetch !== 'undefined') {
    try {
      const qParams = new URLSearchParams();
      if (options?.currentVersion) qParams.set('currentVersion', options.currentVersion.trim());
      if (options?.repo) qParams.set('repo', options.repo.trim());
      if (options?.token) qParams.set('token', options.token.trim());
      const reqHeaders: Record<string, string> = {};
      if (token) reqHeaders['x-github-token'] = token;

      const res = await fetch(`/api/github-updates?${qParams.toString()}`, {
        headers: reqHeaders,
        cache: 'no-store',
      });
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          latestVersion?: string;
          releaseTitle?: string;
          releaseNotes?: string;
          exeDownloadUrl?: string;
          apkDownloadUrl?: string;
          publishedDate?: string;
        };
        if (json?.latestVersion) {
          return {
            version: json.latestVersion,
            releaseTitle: json.releaseTitle,
            releaseNotes: json.releaseNotes,
            exeDownloadUrl: json.exeDownloadUrl,
            apkDownloadUrl: json.apkDownloadUrl,
            publishedDate: json.publishedDate,
          };
        }
      }
    } catch {
      // Fallback to direct GitHub API
    }
  }

  // 2) Direct GitHub API contents endpoint: public/version.json and version.json
  if (typeof fetch !== 'undefined') {
    const ghHeaders: Record<string, string> = {
      Accept: 'application/vnd.github.v3+json',
    };
    if (token) {
      ghHeaders.Authorization = token.toLowerCase().startsWith('bearer ')
        ? token
        : `Bearer ${token}`;
    }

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
 * Verifies current version against remote version.json on GitHub.
 */
export async function verifyVersionAgainstRemote(options?: {
  currentVersion?: string;
  repo?: string;
  token?: string;
}): Promise<VersionVerificationResult> {
  const currentVer = extractSemver(options?.currentVersion) || getCurrentVersion();
  const manifest = await fetchRemoteVersionJson({ ...options, currentVersion: currentVer });

  if (!manifest || !manifest.version) {
    return {
      isNewer: false,
      currentVersion: currentVer,
      remoteVersion: '',
      formattedTargetVersion: '',
      formattedCurrentVersion: formatVersion(currentVer),
      remoteManifest: null,
      status: 'fetch_failed',
    };
  }

  const remoteVer = extractSemver(manifest.version) || manifest.version;
  const isNewer = isNewerVersion(currentVer, remoteVer);

  return {
    isNewer,
    currentVersion: currentVer,
    remoteVersion: remoteVer,
    formattedTargetVersion: formatVersion(remoteVer),
    formattedCurrentVersion: formatVersion(currentVer),
    remoteManifest: manifest,
    status: isNewer ? 'update_available' : 'already_latest',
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
