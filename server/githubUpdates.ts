export interface GitHubUpdatesEnv {
  GITHUB_TOKEN?: string;
  GH_TOKEN?: string;
  GITHUB_REPO?: string;
}

export type UpdateChannel = 'stable' | 'preview';

export interface GitHubUpdateResponse {
  ok: boolean;
  status: 'ok' | 'private_or_not_found' | 'rate_limited' | 'network_error';
  latestVersion: string;
  hasUpdate: boolean;
  channel?: UpdateChannel;
  isPrerelease?: boolean;
  updateReason?: 'newer_version' | 'newer_publish_date';
  releaseTag?: string;
  releaseTitle: string;
  releaseNotes: string;
  exeDownloadUrl: string;
  apkDownloadUrl: string;
  exeSizeBytes?: number;
  apkSizeBytes?: number;
  exeAssetName?: string;
  apkAssetName?: string;
  exeSha256?: string;
  apkSha256?: string;
  portableExeDownloadUrl?: string;
  portableExeSizeBytes?: number;
  portableExeSha256?: string;
  publishedDate: string;
  publishedAt?: string;
  commitSha?: string;
  dateComparison?: 'remote_newer' | 'same' | 'local_newer';
}

export interface GitHubDownloadedFile {
  path: string;
  sha?: string;
  size: number;
}

export interface GitHubDownloadFilesResponse {
  ok: boolean;
  latestVersion: string;
  releaseTag?: string;
  exeDownloadUrl: string;
  apkDownloadUrl: string;
  downloadedFiles: GitHubDownloadedFile[];
  fetchedAt: string;
  error?: string;
}

export const PINNED_GITHUB_REPO = 'yousfyousf/wfm';
const DEFAULT_GITHUB_REPO = PINNED_GITHUB_REPO;
const REQUEST_TIMEOUT_MS = 10_000;

interface ParsedReleaseTimestamp {
  raw: string;
  dateOnly: string;
  hasTime: boolean;
  ms: number;
}

function parseReleaseTimestamp(value?: string | null): ParsedReleaseTimestamp | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const dateOnlyMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnlyMatch) {
    const ms = Date.parse(`${dateOnlyMatch[1]}T00:00:00Z`);
    if (Number.isNaN(ms)) return null;
    return { raw: dateOnlyMatch[1], dateOnly: dateOnlyMatch[1], hasTime: false, ms };
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) return null;
  return {
    raw: trimmed,
    dateOnly: new Date(parsedMs).toISOString().slice(0, 10),
    hasTime: /[T ]\d{2}:\d{2}/.test(trimmed),
    ms: parsedMs,
  };
}

function pickNewestTimestamp(...values: Array<string | undefined | null>): string {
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

export function comparePublishTimestamps(
  localTimestamp?: string | null,
  remoteTimestamp?: string | null
): 'remote_newer' | 'same' | 'local_newer' | undefined {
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

function isTrustedGitHubDownloadUrl(rawUrl: string | undefined, pinnedRepo: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'github.com') {
      return parsed.pathname.toLowerCase().startsWith(`/${pinnedRepo.toLowerCase()}/`);
    }
    return host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com';
  } catch {
    return false;
  }
}

export function normalizeGitHubRepoSlug(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return DEFAULT_GITHUB_REPO;

  const withoutUrl = trimmed
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = withoutUrl.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const owner = parts[0].replace(/[^a-zA-Z0-9_.-]/g, '');
    const repo = parts[1].replace(/[^a-zA-Z0-9_.-]/g, '');
    if (owner && repo) {
      return `${owner}/${repo}`;
    }
  }
  return DEFAULT_GITHUB_REPO;
}

export function extractSemverFromText(text?: string): string {
  if (!text) return '';
  const match = String(text).match(/(\d+\.\d+\.\d+(?:\.\d+)?)/);
  return match ? match[1] : '';
}

export function compareSemverStrings(current: string, target: string): number {
  const parse = (v: string) =>
    v
      .replace(/^[^\d]*/, '')
      .split('.')
      .map((x) => parseInt(x, 10) || 0);
  const [c1 = 0, c2 = 0, c3 = 0, c4 = 0] = parse(current);
  const [t1 = 0, t2 = 0, t3 = 0, t4 = 0] = parse(target);
  if (t1 !== c1) return t1 - c1;
  if (t2 !== c2) return t2 - c2;
  if (t3 !== c3) return t3 - c3;
  return t4 - c4;
}

function selectLatestCompletePreviewRelease(
  releases: unknown,
  repo: string
): Record<string, unknown> | null {
  if (!Array.isArray(releases)) return null;
  const candidates = releases.flatMap((raw, index) => {
    if (!raw || typeof raw !== 'object') return [];
    const release = raw as Record<string, unknown>;
    const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
    const name = typeof release.name === 'string' ? release.name : '';
    const version = extractSemverFromText(tag) || extractSemverFromText(name);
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
        isTrustedGitHubDownloadUrl(
          typeof asset.browser_download_url === 'string' ? asset.browser_download_url : undefined,
          repo
        )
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
    const versionOrder = compareSemverStrings(a.version, b.version);
    if (versionOrder !== 0) return versionOrder;
    if (a.timestampMs !== b.timestampMs) return b.timestampMs - a.timestampMs;
    return a.index - b.index;
  });
  return candidates[0]?.release || null;
}

export function createGitHubUpdatesClient(deps?: {
  getEnv?: () => GitHubUpdatesEnv;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}) {
  const getEnv = deps?.getEnv ?? (() => process.env as GitHubUpdatesEnv);
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? REQUEST_TIMEOUT_MS;

    const fetchJsonWithTimeout = async (
    url: string,
    headers: Record<string, string>
  ): Promise<{ ok: boolean; status: number; data: unknown }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  };

  const checkLatestFromGitHub = async (params: {
    currentVersion?: string;
    localPublishedDate?: string;
    channel?: UpdateChannel;
  }): Promise<GitHubUpdateResponse> => {
    const env = getEnv();
    const repo = normalizeGitHubRepoSlug(env.GITHUB_REPO || PINNED_GITHUB_REPO);
    const channel: UpdateChannel = params.channel === 'preview' ? 'preview' : 'stable';
    const assetReleaseTag = channel === 'preview' ? 'preview-build' : 'latest-build';
    const currentVersion = (params.currentVersion || '2.0.96').replace(/^[^\d]*/, '') || '2.0.96';
    const token = (env.GITHUB_TOKEN || env.GH_TOKEN || '').trim();

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github.v3+json',
      'User-Agent': 'BalaghatTracker-Updater',
    };
    if (token) {
      headers.Authorization = token.toLowerCase().startsWith('bearer ')
        ? token
        : `Bearer ${token}`;
    }

    try {
      // 1) Check GitHub releases (latest first, then full releases list)
      let releaseData: Record<string, unknown> | null = null;
      let lastStatus = 200;

      // Independent first-round requests in parallel: sequential rounds
      // multiplied the wait on slow/offline connections (each request has
      // its own 10s timeout). Fallbacks below stay sequential.
      const skippedStableLookup = { ok: false, status: 404, data: null };
      const [latestRes, firstContentsRes, firstCommitsRes, rawManifestRes] = await Promise.all([
        fetchJsonWithTimeout(
          channel === 'preview'
            ? `https://api.github.com/repos/${repo}/releases?per_page=30`
            : `https://api.github.com/repos/${repo}/releases/latest`,
          headers
        ),
        channel === 'stable'
          ? fetchJsonWithTimeout(`https://api.github.com/repos/${repo}/contents/public/version.json`, headers)
          : Promise.resolve(skippedStableLookup),
        channel === 'stable'
          ? fetchJsonWithTimeout(`https://api.github.com/repos/${repo}/commits/main`, headers)
          : Promise.resolve(skippedStableLookup),
        // Raw manifest: no GitHub API rate limit/auth. When the cloud
        // server's API access is throttled this still sees the real
        // latest version instead of reporting the caller's own.
        channel === 'stable'
          ? fetchJsonWithTimeout(
              `https://raw.githubusercontent.com/${repo}/main/public/version.json`,
              { 'User-Agent': 'BalaghatTracker-Updater' }
            )
          : Promise.resolve(skippedStableLookup),
      ]);
      lastStatus = latestRes.status;

      if (channel === 'preview' && latestRes.ok && Array.isArray(latestRes.data)) {
        releaseData = selectLatestCompletePreviewRelease(latestRes.data, repo);
      } else if (latestRes.ok && latestRes.data && typeof latestRes.data === 'object') {
        releaseData = latestRes.data as Record<string, unknown>;
      } else if (latestRes.status === 404) {
        const listRes = await fetchJsonWithTimeout(
          `https://api.github.com/repos/${repo}/releases?per_page=5`,
          headers
        );
        lastStatus = listRes.status;
        if (listRes.ok && Array.isArray(listRes.data) && listRes.data.length > 0) {
          const releases = listRes.data as Array<Record<string, unknown>>;
          releaseData = channel === 'preview'
            ? selectLatestCompletePreviewRelease(releases, repo)
            : releases[0];
        }
      }

      if (channel === 'preview' && !releaseData) {
        const rateLimited = [401, 403, 429].includes(latestRes.status);
        const previewUrl = `https://github.com/${repo}/releases/download/${assetReleaseTag}`;
        return {
          ok: !rateLimited,
          status: rateLimited ? 'rate_limited' : 'ok',
          latestVersion: currentVersion,
          hasUpdate: false,
          channel,
          isPrerelease: false,
          releaseTitle: rateLimited
            ? 'تعذر فحص إصدارات المعاينة مؤقتاً'
            : 'لا يوجد إصدار معاينة منشور حالياً',
          releaseNotes: rateLimited
            ? 'أعد المحاولة لاحقاً أو افتح صفحة الإصدارات التجريبية على GitHub.'
            : 'ستظهر تحديثات المعاينة هنا فور نشر إصدار تجريبي جديد.',
          exeDownloadUrl: `${previewUrl}/BalaghatTracker-Setup-x64.exe`,
          apkDownloadUrl: `${previewUrl}/BalaghatTracker-Android.apk`,
          portableExeDownloadUrl: `${previewUrl}/BalaghatTracker-Portable-x64.exe`,
          // An empty timestamp keeps clients from treating this no-preview
          // response as a newer same-version build.
          publishedDate: '',
        };
      }

      // 2) Also check public/version.json & latest commit on main branch on GitHub
      let repoVersionJson: Record<string, unknown> | null =
        channel === 'stable' &&
        rawManifestRes.ok &&
        rawManifestRes.data &&
        typeof rawManifestRes.data === 'object' &&
        typeof (rawManifestRes.data as { version?: unknown }).version === 'string'
          ? (rawManifestRes.data as Record<string, unknown>)
          : null;
      let latestCommitSha = '';
      let latestCommitDate = '';
      let latestCommitMessage = '';

      let contentsRes = firstContentsRes;
      if (channel === 'stable' && !contentsRes.ok && contentsRes.status === 404) {
        contentsRes = await fetchJsonWithTimeout(
          `https://api.github.com/repos/${repo}/contents/version.json`,
          headers
        );
      }
      if (channel === 'stable' && !repoVersionJson && contentsRes.ok && contentsRes.data && typeof contentsRes.data === 'object') {
        const encoded = (contentsRes.data as { content?: string }).content;
        if (typeof encoded === 'string' && encoded.trim()) {
          try {
            const decoded = Buffer.from(encoded.replace(/\n/g, ''), 'base64').toString('utf-8');
            const parsed = JSON.parse(decoded);
            if (parsed && typeof parsed === 'object') {
              repoVersionJson = parsed as Record<string, unknown>;
            }
          } catch {
            // ignore invalid JSON in remote version.json
          }
        }
      }

      // Check package.json on GitHub if public/version.json was not found
      if (channel === 'stable' && (!repoVersionJson || !repoVersionJson.version)) {
        const pkgRes = await fetchJsonWithTimeout(
          `https://api.github.com/repos/${repo}/contents/package.json`,
          headers
        );
        if (pkgRes.ok && pkgRes.data && typeof pkgRes.data === 'object') {
          const encoded = (pkgRes.data as { content?: string }).content;
          if (typeof encoded === 'string' && encoded.trim()) {
            try {
              const decoded = Buffer.from(encoded.replace(/\n/g, ''), 'base64').toString('utf-8');
              const parsed = JSON.parse(decoded);
              if (parsed && typeof parsed === 'object' && parsed.version) {
                repoVersionJson = {
                  ...repoVersionJson,
                  ...parsed,
                  version: parsed.version,
                };
              }
            } catch {
              // ignore
            }
          }
        }
      }

      if (!releaseData && lastStatus === 404 && contentsRes.status === 404 && !repoVersionJson?.version) {
        return {
          ok: false,
          status: 'private_or_not_found',
          latestVersion: currentVersion,
          hasUpdate: false,
          releaseTitle: 'المستودع خاص أو غير متاح بدون رمز وصول',
          releaseNotes: token
            ? `تعذر العثور على إصدار أو ملف version.json في مستودع (${repo}). تأكد من رفع الملفات أو نشر Release.`
            : `المستودع (${repo}) خاص أو لا يحتوي على ملف version.json منشور. لفحص المستودع الخاص، أضف GITHUB_TOKEN في إعدادات الأسرار (Secrets) أو اربط مستودعاً عاماً في الإعدادات.`,
          exeDownloadUrl: `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Setup-x64.exe`,
          apkDownloadUrl: `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Android.apk`,
          publishedDate: new Date().toISOString().slice(0, 10),
        };
      }

      if (!releaseData && !repoVersionJson?.version && [401, 403, 429].includes(lastStatus)) {
        return {
          ok: false,
          status: 'rate_limited',
          latestVersion: currentVersion,
          hasUpdate: false,
          releaseTitle: 'تم تجاوز حد طلبات الفحص مؤقتاً',
          releaseNotes: 'يرجى المحاولة مرة أخرى بعد قليل أو ضبط GITHUB_TOKEN لزيادة حد الطلبات.',
          exeDownloadUrl: `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Setup-x64.exe`,
          apkDownloadUrl: `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Android.apk`,
          publishedDate: new Date().toISOString().slice(0, 10),
        };
      }

      let commitsRes = firstCommitsRes;
      if (!commitsRes.ok && commitsRes.status === 404) {
        commitsRes = await fetchJsonWithTimeout(
          `https://api.github.com/repos/${repo}/commits/master`,
          headers
        );
      }
      if (commitsRes.ok && commitsRes.data && typeof commitsRes.data === 'object') {
        const cData = commitsRes.data as {
          sha?: string;
          commit?: { message?: string; committer?: { date?: string } };
        };
        latestCommitSha = (cData.sha || '').slice(0, 7);
        latestCommitDate = cData.commit?.committer?.date || '';
        latestCommitMessage = (cData.commit?.message || '').split('\n')[0] || '';
      }

      // 3) Combine release metadata & remote version metadata from GitHub
      const tagStr = typeof releaseData?.tag_name === 'string' ? releaseData.tag_name : '';
      const relName = typeof releaseData?.name === 'string' ? releaseData.name : '';
      const relBody = typeof releaseData?.body === 'string' ? releaseData.body : '';
      const relPublishedAt =
        typeof releaseData?.published_at === 'string' ? releaseData.published_at : '';
      const relUpdatedAt =
        typeof releaseData?.updated_at === 'string' ? releaseData.updated_at : '';

      const versionFromTag = extractSemverFromText(tagStr);
      const versionFromTitle = extractSemverFromText(relName);
      const versionFromRepoJson = channel === 'stable' ? extractSemverFromText(
        typeof repoVersionJson?.version === 'string' ? repoVersionJson.version : ''
      ) : '';

      const candidateVersions = [
        versionFromTag,
        versionFromTitle,
        versionFromRepoJson,
      ].filter(Boolean);

      const remoteHighestVersion =
        candidateVersions.length > 0
          ? candidateVersions.reduce(
              (max, c) => (compareSemverStrings(max, c) > 0 ? c : max),
              candidateVersions[0]
            )
          : '';

      let exeDownloadUrl = `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Setup-x64.exe`;
      let apkDownloadUrl = `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Android.apk`;
      let exeSizeBytes: number | undefined;
      let apkSizeBytes: number | undefined;
      let exeAssetName: string | undefined;
      let apkAssetName: string | undefined;
      let portableExeDownloadUrl = `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Portable-x64.exe`;
      let portableExeSizeBytes: number | undefined;
      let portableExeSha256: string | undefined;
      let exeSha256: string | undefined;
      let apkSha256: string | undefined;
      const parseDigest = (d: unknown) =>
        typeof d === 'string' && /^sha256:[0-9a-f]{64}$/i.test(d)
          ? d.slice('sha256:'.length).toLowerCase()
          : undefined;
      const assetTimestamps: string[] = [];
      if (Array.isArray(releaseData?.assets)) {
        const assets = releaseData.assets as Array<{
          name?: string;
          size?: number;
          browser_download_url?: string;
          digest?: string;
          updated_at?: string;
          created_at?: string;
        }>;
        for (const asset of assets) {
          if (typeof asset.updated_at === 'string') assetTimestamps.push(asset.updated_at);
          if (typeof asset.created_at === 'string') assetTimestamps.push(asset.created_at);
        }
        const setupExe = assets.find(
          (a) =>
            (a.name || '').toLowerCase().includes('setup') &&
            (a.name || '').toLowerCase().endsWith('.exe')
        );
        const anyExe =
          setupExe ||
          assets.find((a) => (a.name || '').toLowerCase().endsWith('.exe'));
        const apkAsset = assets.find((a) =>
          (a.name || '').toLowerCase().endsWith('.apk')
        );
        const portableAsset = assets.find(
          (a) =>
            (a.name || '').toLowerCase().includes('portable') &&
            (a.name || '').toLowerCase().endsWith('.exe')
        );
        if (isTrustedGitHubDownloadUrl(portableAsset?.browser_download_url, repo)) {
          portableExeDownloadUrl = portableAsset!.browser_download_url!;
          if (typeof portableAsset?.size === 'number' && portableAsset.size > 0) {
            portableExeSizeBytes = portableAsset.size;
          }
          portableExeSha256 = parseDigest(portableAsset?.digest);
        }
        if (isTrustedGitHubDownloadUrl(anyExe?.browser_download_url, repo)) {
          exeDownloadUrl = anyExe!.browser_download_url!;
          exeAssetName = anyExe!.name;
          if (typeof anyExe?.size === 'number' && Number.isFinite(anyExe.size) && anyExe.size > 0) {
            exeSizeBytes = anyExe.size;
          }
          exeSha256 = parseDigest(anyExe?.digest);
        }
        if (isTrustedGitHubDownloadUrl(apkAsset?.browser_download_url, repo)) {
          apkDownloadUrl = apkAsset!.browser_download_url!;
          apkAssetName = apkAsset!.name;
          if (typeof apkAsset?.size === 'number' && Number.isFinite(apkAsset.size) && apkAsset.size > 0) {
            apkSizeBytes = apkAsset.size;
          }
          apkSha256 = parseDigest(apkAsset?.digest);
        }
      }

      const repoVersionTimestamp = channel === 'stable' ? pickNewestTimestamp(
        typeof repoVersionJson?.publishedAt === 'string' ? repoVersionJson.publishedAt : '',
        typeof repoVersionJson?.publishedDate === 'string' ? repoVersionJson.publishedDate : ''
      ) : '';
      const newestRemoteTimestamp = pickNewestTimestamp(
        relUpdatedAt,
        relPublishedAt,
        ...assetTimestamps,
        repoVersionTimestamp,
        channel === 'stable' ? latestCommitDate : ''
      );
      const publishedDate = (
        newestRemoteTimestamp ||
        new Date().toISOString()
      ).slice(0, 10);

      const dateComparison = comparePublishTimestamps(
        params.localPublishedDate,
        newestRemoteTimestamp || publishedDate
      );

      const hasNewerSemver =
        Boolean(remoteHighestVersion && compareSemverStrings(currentVersion, remoteHighestVersion) > 0);
      const isSameSemver =
        Boolean(remoteHighestVersion && compareSemverStrings(currentVersion, remoteHighestVersion) === 0);
      const hasNewerPublishDate = Boolean(isSameSemver && dateComparison === 'remote_newer');

      const hasUpdate = hasNewerSemver || hasNewerPublishDate;
      const updateReason: 'newer_version' | 'newer_publish_date' | undefined = hasNewerSemver
        ? 'newer_version'
        : hasNewerPublishDate
        ? 'newer_publish_date'
        : undefined;

      const reportedLatestVersion = remoteHighestVersion || currentVersion;

      let releaseTitle = '';
      let releaseNotes = '';

      if (hasNewerSemver) {
        releaseTitle =
          (typeof repoVersionJson?.releaseTitle === 'string' && repoVersionJson.releaseTitle) ||
          relName ||
          `تحديث جديد متاح على GitHub (v${reportedLatestVersion})`;
        releaseNotes =
          (typeof repoVersionJson?.releaseNotes === 'string' && repoVersionJson.releaseNotes) ||
          (latestCommitMessage ? `آخر تحديث (${latestCommitSha}): ${latestCommitMessage}` : '') ||
          relBody ||
          'يتوفر تحديث جديد جاهز للتحميل والتثبيت داخل البرنامج.';
      } else if (hasNewerPublishDate) {
        const localDateShort = (params.localPublishedDate || '').trim().slice(0, 10);
        releaseTitle =
          relName ||
          (typeof repoVersionJson?.releaseTitle === 'string' && repoVersionJson.releaseTitle) ||
          `يتوفر تحديث أحدث بنفس الإصدار (v${currentVersion})`;
        releaseNotes =
          (typeof repoVersionJson?.releaseNotes === 'string' && repoVersionJson.releaseNotes) ||
          (latestCommitMessage ? `آخر تحديث (${latestCommitSha}): ${latestCommitMessage}` : '') ||
          relBody ||
          `تم نشر حزمة أحدث على GitHub بتاريخ ${publishedDate} (أحدث من تاريخ نسختك المثبتة ${localDateShort}). يمكنك التحديث والتثبيت مباشرة.`;
      } else if (remoteHighestVersion && compareSemverStrings(currentVersion, remoteHighestVersion) < 0) {
        releaseTitle = `نسختك الحالية (v${currentVersion}) أحدث من مستودع GitHub (v${remoteHighestVersion})`;
        releaseNotes = `الإصدار المتاح على GitHub حالياً هو v${remoteHighestVersion} بتاريخ ${publishedDate}. نسختك الحالية (v${currentVersion}) لم تُرفع على GitHub بعد ولا يوجد تحديث أحدث.`;
      } else if (remoteHighestVersion && isSameSemver) {
        releaseTitle = `البرنامج محدث ومطابق لمستودع GitHub (v${currentVersion})`;
        releaseNotes = `الإصدار وتاريخ النشر (${publishedDate}) متطابقان مع مستودع GitHub ولا يوجد إصدار أحدث.`;
      } else {
        releaseTitle = `أنت تستخدم الإصدار (v${currentVersion})`;
        releaseNotes = 'لم يتم العثور على إصدارات أحدث منشورة على GitHub.';
      }

      return {
        ok: true,
        status: 'ok',
        latestVersion: reportedLatestVersion,
        hasUpdate,
        channel,
        isPrerelease: releaseData?.prerelease === true,
        ...(updateReason ? { updateReason } : {}),
        releaseTag: tagStr || undefined,
        releaseTitle,
        releaseNotes,
        exeDownloadUrl,
        apkDownloadUrl,
        ...(exeSizeBytes ? { exeSizeBytes } : {}),
        ...(apkSizeBytes ? { apkSizeBytes } : {}),
        ...(exeAssetName ? { exeAssetName } : {}),
        ...(apkAssetName ? { apkAssetName } : {}),
        ...(exeSha256 ? { exeSha256 } : {}),
        ...(apkSha256 ? { apkSha256 } : {}),
        portableExeDownloadUrl,
        ...(portableExeSizeBytes ? { portableExeSizeBytes } : {}),
        ...(portableExeSha256 ? { portableExeSha256 } : {}),
        publishedDate,
        publishedAt: newestRemoteTimestamp || relPublishedAt || latestCommitDate || undefined,
        commitSha: latestCommitSha || undefined,
        dateComparison,
      };
    } catch {
      return {
        ok: false,
        status: 'network_error',
        latestVersion: currentVersion,
        hasUpdate: false,
        channel,
        releaseTitle: 'تعذر الاتصال بخادم التحديثات حالياً',
        releaseNotes: 'تحقق من اتصال الإنترنت ثم أعد المحاولة.',
        exeDownloadUrl: `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Setup-x64.exe`,
        apkDownloadUrl: `https://github.com/${repo}/releases/download/${assetReleaseTag}/BalaghatTracker-Android.apk`,
        publishedDate: new Date().toISOString().slice(0, 10),
      };
    }
  };

  const downloadLatestGithubFiles = async (params?: {
    targetVersion?: string;
  }): Promise<GitHubDownloadFilesResponse> => {
    const env = getEnv();
    const repo = normalizeGitHubRepoSlug(env.GITHUB_REPO || PINNED_GITHUB_REPO);
    const token = (env.GITHUB_TOKEN || env.GH_TOKEN || '').trim();
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github.v3+json',
      'User-Agent': 'BalaghatTracker-Updater',
    };
    if (token) {
      headers.Authorization = token.toLowerCase().startsWith('bearer ')
        ? token
        : `Bearer ${token}`;
    }

    const latestMeta = await checkLatestFromGitHub({
      currentVersion: params?.targetVersion,
    });

    const filesToFetch = ['public/version.json', 'package.json', 'index.html'];
    const downloadedFiles: GitHubDownloadedFile[] = (
      await Promise.all(
        filesToFetch.map(async (filePath): Promise<GitHubDownloadedFile | null> => {
          try {
            const res = await fetchJsonWithTimeout(
              `https://api.github.com/repos/${repo}/contents/${filePath}`,
              headers
            );
            if (res.ok && res.data && typeof res.data === 'object') {
              const fileObj = res.data as {
                path?: string;
                sha?: string;
                size?: number;
                content?: string;
              };
              const decodedLen =
                typeof fileObj.content === 'string'
                  ? Buffer.from(fileObj.content.replace(/\n/g, ''), 'base64').length
                  : Number(fileObj.size || 0);
              return {
                path: fileObj.path || filePath,
                sha: fileObj.sha,
                size: decodedLen,
              };
            }
          } catch {
            // continue downloading remaining manifest files
          }
          return null;
        })
      )
    ).filter((f): f is GitHubDownloadedFile => Boolean(f));

    return {
      ok: latestMeta.ok || downloadedFiles.length > 0,
      latestVersion: latestMeta.latestVersion,
      releaseTag: latestMeta.releaseTag,
      exeDownloadUrl: latestMeta.exeDownloadUrl,
      apkDownloadUrl: latestMeta.apkDownloadUrl,
      downloadedFiles,
      fetchedAt: new Date().toISOString(),
      ...(!latestMeta.ok && downloadedFiles.length === 0
        ? { error: latestMeta.releaseTitle }
        : {}),
    };
  };

  return {
    checkLatestFromGitHub,
    downloadLatestGithubFiles,
  };
}
