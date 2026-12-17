import fs from 'node:fs';
import path from 'node:path';

/** Python companion-app file collection — extracted from server.ts (stability split). */
export interface PythonFileEntry {
  relativePath: string;
  name: string;
  content: string;
  language: string;
}

export function collectPythonFiles(dir: string, baseDir: string = dir): PythonFileEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: PythonFileEntry[] = [];

  for (const entry of entries) {
    if (entry.name === '__pycache__' || entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectPythonFiles(fullPath, baseDir));
    } else {
      const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      const ext = path.extname(entry.name).toLowerCase();
      const language =
        ext === '.py' ? 'python' : ext === '.md' ? 'markdown' : 'text';
      results.push({
        relativePath: rel,
        name: entry.name,
        content: fs.readFileSync(fullPath, 'utf-8'),
        language,
      });
    }
  }

  return results.sort((a, b) => {
    const order = [
      'main.py',
      'ui_main.py',
      'ui_settings.py',
      'database.py',
      'excel_exporter.py',
      'onedrive_sync.py',
      'calculations.py',
      'config.py',
      'requirements.txt',
      'README.md',
    ];
    const ia = order.indexOf(a.relativePath);
    const ib = order.indexOf(b.relativePath);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.relativePath.localeCompare(b.relativePath);
  });
}
