/**
 * Utility to fix and normalize Windows and OneDrive paths by replacing backslashes
 * and standardizing path separators to prevent sync failures on Windows.
 */
export function fixAndNormalizeOneDrivePath(dirPath: string): string {
  if (!dirPath || typeof dirPath !== 'string') return '';
  let cleaned = dirPath.trim();
  
  // Replace forward/backward slashes appropriately for Windows drive paths
  if (/^[A-Za-z]:[\\\/]/.test(cleaned)) {
    cleaned = cleaned.replace(/\//g, '\\').replace(/\\\\+/g, '\\');
  } else {
    cleaned = cleaned.replace(/\\/g, '/').replace(/\/+/g, '/');
  }

  // Trim trailing slash/backslash if present unless root drive C:\
  if (cleaned.length > 3 && (cleaned.endsWith('\\') || cleaned.endsWith('/'))) {
    cleaned = cleaned.slice(0, -1);
  }

  return cleaned;
}

export function normalizePathSeparators(pathStr: string): string {
  return fixAndNormalizeOneDrivePath(pathStr);
}
