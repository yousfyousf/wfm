// Detects whether the UI runs inside the installed apps (Windows EXE via
// Electron, Android APK via Capacitor) where the Express server routes
// (/api/...) do not exist, and returns download links that work there.

export const GITHUB_REPO_URL = 'https://github.com/yousfyousf/wfm';
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases/latest`;
export const GITHUB_PYTHON_SOURCE_URL = `${GITHUB_REPO_URL}/tree/main/python_app`;

interface RuntimeWindowLike {
  location?: { protocol?: string };
  electronPlatform?: { isElectron?: boolean };
  Capacitor?: { isNativePlatform?: () => boolean };
}

export interface AppDownloadLinks {
  exe: string;
  apk: string;
  pythonZip: string;
  /** true when links point to GitHub pages that should open in the browser */
  external: boolean;
}

function getRuntimeWindow(): RuntimeWindowLike | undefined {
  return typeof window === 'undefined'
    ? undefined
    : (window as unknown as RuntimeWindowLike);
}

export function isStandaloneApp(win: RuntimeWindowLike | undefined = getRuntimeWindow()): boolean {
  if (!win) return false;
  if (win.electronPlatform?.isElectron) return true;
  if (win.location?.protocol === 'file:') return true;
  try {
    if (win.Capacitor?.isNativePlatform?.()) return true;
  } catch {
    // ignore detection errors
  }
  return false;
}

export function getAppDownloadLinks(
  win: RuntimeWindowLike | undefined = getRuntimeWindow()
): AppDownloadLinks {
  if (isStandaloneApp(win)) {
    return {
      exe: GITHUB_RELEASES_URL,
      apk: GITHUB_RELEASES_URL,
      pythonZip: GITHUB_PYTHON_SOURCE_URL,
      external: true,
    };
  }
  return {
    exe: '/api/download-exe',
    apk: '/api/download-apk',
    pythonZip: '/api/python-zip',
    external: false,
  };
}
