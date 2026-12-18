#!/usr/bin/env node
/**
 * Pre-release gate — run before EVERY release (npm run test:release):
 * 1) typecheck, 2) full test suite, 3) production build,
 * 4) boot the real server on a temp DATA_DIR and probe it over HTTP:
 *    version endpoint, unknown API 404, removed companion endpoint 404,
 *    dashboard system-status requires owner auth (401), security
 *    headers present. Any failure exits non-zero; do not release.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureBuildSize, formatMB } from './build-size.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const step = (name) => console.log(`\n[pre-release] ${name}`);
const fail = (msg) => {
  console.error(`[pre-release] FAILED: ${msg}`);
  process.exit(1);
};

function run(cmd, args, name) {
  step(name);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) fail(`${name} exited ${r.status}`);
}

run('npx', ['tsc', '--noEmit'], 'typecheck');
run('npm', ['test'], 'full test suite (unit + UI)');
run('npm', ['run', 'build'], 'production build');

step('production build size guard (dist + prod deps < 240MB safe limit)');
{
  const m = measureBuildSize(root);
  console.log(`  dist ${formatMB(m.distBytes)} + prod deps ${formatMB(m.prodDepsBytes)} (${m.prodDepCount} packages) = ${formatMB(m.totalBytes)} / ${formatMB(m.limitBytes)}`);
  if (!m.ok) fail(`build size ${formatMB(m.totalBytes)} exceeds safe limit ${formatMB(m.limitBytes)} (AI Studio publish cap ~250MB)`);
  console.log('  build size guard OK');
}

step('boot real server + HTTP probes');
const port = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.listen(0, '127.0.0.1', () => {
    const p = srv.address().port;
    srv.close(() => resolve(p));
  });
  srv.on('error', reject);
});
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-pre-release-'));
const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  cwd: root,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    DATA_DIR: dataDir,
    DATABASE_URL: '',
    SQL_HOST: '',
    SQL_USER: '',
    SQL_PASSWORD: '',
    SQL_DB_NAME: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => (log += d));
child.stderr.on('data', (d) => (log += d));
const base = `http://127.0.0.1:${port}`;
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i += 1) {
    try {
      const res = await fetch(`${base}/api/version`);
      up = res.ok;
    } catch { /* not up yet */ }
    if (!up) await new Promise((r) => setTimeout(r, 300));
  }
  if (!up) fail(`server did not start:\n${log}`);

  const version = await fetch(`${base}/api/version`);
  const versionBody = await version.json().catch(() => ({}));
  if (!version.ok || !versionBody.version) fail(`/api/version bad: ${version.status}`);
  console.log(`  version endpoint OK (${versionBody.version})`);
  if (!version.headers.get('x-content-type-options')) fail('missing security headers');
  // On-device OCR compiles WebAssembly in the browser: production
  // CSP without 'wasm-unsafe-eval' silently killed PaddleOCR and
  // Tesseract on the published site (2026-12-18).
  const csp = version.headers.get('content-security-policy') || '';
  if (!csp.includes("'wasm-unsafe-eval'")) fail('CSP missing wasm-unsafe-eval (OCR engines would be blocked)');
  console.log('  CSP allows on-device OCR (wasm-unsafe-eval) OK');
  for (const asset of ['det.onnx', 'rec.onnx']) {
    const res = await fetch(`${base}/ocr-paddle/${asset}`, { method: 'HEAD' });
    if (!res.ok) fail(`/ocr-paddle/${asset} not served: ${res.status}`);
  }
  console.log('  PaddleOCR assets served OK');

  const unknown = await fetch(`${base}/api/definitely-not-a-route`);
  if (unknown.status !== 404) fail(`unknown API should 404, got ${unknown.status}`);
  console.log('  unknown API 404 OK');

  const companion = await fetch(`${base}/api/companion/health`);
  if (companion.status !== 404) fail(`companion endpoint must be gone (404), got ${companion.status}`);
  console.log('  companion endpoint removed OK');

  const telegram = await fetch(`${base}/api/telegram/webhook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (telegram.status !== 404) fail(`telegram webhook must be gone (404), got ${telegram.status}`);
  console.log('  telegram webhook removed OK');

  const dash = await fetch(`${base}/api/dashboard/system-status`);
  if (dash.status !== 401 && dash.status !== 403)
    fail(`dashboard system-status must require owner auth, got ${dash.status}`);
  console.log('  dashboard auth guard OK');
} finally {
  child.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
}
console.log('\n[pre-release] ALL CHECKS PASSED — safe to bump + release.');
