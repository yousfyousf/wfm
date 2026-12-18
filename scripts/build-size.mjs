#!/usr/bin/env node
/**
 * Production build-size guard (audit 17:13): AI Studio rejects
 * publishes over ~250MB, and 2.0.79 already hit that once. The
 * pre-release gate measures dist + production dependencies
 * (node_modules paths from `npm ls --omit=dev`) and fails above a
 * safe limit so the surprise never reaches publish time again.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUILD_SIZE_LIMIT_BYTES = 240 * 1024 * 1024; // safe margin under 250MB

export function dirSizeBytes(dir) {
  let total = 0;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else if (entry.isFile()) {
      try { total += fs.statSync(full).size; } catch { /* raced delete */ }
    }
    // Symlinks are not followed: npm trees are real dirs, and
    // following links could double-count or escape the tree.
  }
  return total;
}

/** Absolute node_modules paths of production deps (transitive). */
export function prodDependencyPaths(root) {
  const r = spawnSync('npm', ['ls', '--omit=dev', '--parseable', '--all'], {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const lines = String(r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const paths = [...new Set(lines.filter((l) => l.includes('node_modules')))];
  if (paths.length) return paths;
  // Fallback: direct dependencies only (still catches a giant addition).
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    return Object.keys(pkg.dependencies || {}).map((name) =>
      path.join(root, 'node_modules', ...name.split('/'))
    );
  } catch {
    return [];
  }
}

export function measureBuildSize(root, limitBytes = BUILD_SIZE_LIMIT_BYTES) {
  const distBytes = dirSizeBytes(path.join(root, 'dist'));
  const depPaths = prodDependencyPaths(root);
  // A nested dep inside an already-counted parent must not double-count.
  const sorted = [...depPaths].sort((a, b) => a.length - b.length);
  const counted = [];
  let prodDepsBytes = 0;
  for (const depPath of sorted) {
    if (counted.some((parent) => depPath.startsWith(parent + path.sep))) continue;
    counted.push(depPath);
    prodDepsBytes += dirSizeBytes(depPath);
  }
  const totalBytes = distBytes + prodDepsBytes;
  return {
    distBytes,
    prodDepsBytes,
    totalBytes,
    limitBytes,
    ok: totalBytes <= limitBytes,
    prodDepCount: counted.length,
  };
}

export const formatMB = (bytes) => `${(bytes / 1048576).toFixed(1)}MB`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const m = measureBuildSize(root);
  console.log(
    `dist ${formatMB(m.distBytes)} + prod deps ${formatMB(m.prodDepsBytes)} (${m.prodDepCount} packages) = ${formatMB(m.totalBytes)} / limit ${formatMB(m.limitBytes)}`
  );
  if (!m.ok) {
    console.error('BUILD SIZE GUARD FAILED: production build is over the safe limit.');
    process.exit(1);
  }
}
