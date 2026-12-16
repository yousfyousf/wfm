import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Regression guard: desktop-electron/resumableDownload.cjs was required by
// main.cjs but missing from electron-builder `build.files`, so the installed
// Windows app crashed at startup with "Cannot find module
// ./resumableDownload.cjs" from app.asar/main.cjs. Every local module the
// Electron main/preload processes require (transitively) must be matched by
// the packaging `files` globs.

const ELECTRON_DIR = path.resolve(process.cwd(), 'desktop-electron');

function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .split('**')
    .map((part) =>
      part
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '[^/]')
    )
    .join('.*');
  return new RegExp(`^${escaped}$`);
}

function isPackaged(relativePath: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    if (pattern === relativePath) return true;
    if (globToRegExp(pattern).test(relativePath)) return true;
    // A bare directory entry packages everything under it.
    if (!pattern.includes('*') && relativePath.startsWith(`${pattern}/`)) return true;
    return false;
  });
}

function localRequires(filePath: string): string[] {
  const source = fs.readFileSync(filePath, 'utf8');
  const specs: string[] = [];
  const requirePattern = /require\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = requirePattern.exec(source)) !== null) {
    specs.push(match[1]);
  }
  return specs;
}

function resolveLocalModule(fromFile: string, spec: string): string | null {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const candidate of [base, `${base}.cjs`, `${base}.js`, path.join(base, 'index.cjs'), path.join(base, 'index.js')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

test('every local module required by Electron main/preload is included in electron-builder files', () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(ELECTRON_DIR, 'package.json'), 'utf8')
  ) as { main?: string; build?: { files?: string[] } };
  const patterns = pkg.build?.files ?? [];
  assert.ok(patterns.length > 0, 'electron-builder build.files must not be empty');

  const entryPoints = [pkg.main ?? 'main.cjs', 'preload.cjs'];
  const visited = new Set<string>();
  const queue = entryPoints.map((entry) => path.join(ELECTRON_DIR, entry));

  while (queue.length > 0) {
    const file = queue.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    assert.ok(fs.existsSync(file), `Electron entry/module missing on disk: ${file}`);

    const relative = path.relative(ELECTRON_DIR, file).split(path.sep).join('/');
    assert.ok(
      isPackaged(relative, patterns),
      `${relative} is required by the Electron main process but not matched by build.files ${JSON.stringify(patterns)} — the installed app would crash with "Cannot find module"`
    );

    for (const spec of localRequires(file)) {
      const resolved = resolveLocalModule(file, spec);
      assert.ok(resolved, `Cannot resolve local require '${spec}' from ${relative}`);
      queue.push(resolved);
    }
  }

  // The specific module whose absence crashed v2.0.32 on Windows.
  assert.ok(
    [...visited].some((file) => file.endsWith('resumableDownload.cjs')),
    'resumableDownload.cjs must be reachable from main.cjs requires'
  );
});
