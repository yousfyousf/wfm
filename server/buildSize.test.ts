import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// @ts-ignore - plain .mjs helper shared with the pre-release gate
import { dirSizeBytes, measureBuildSize, BUILD_SIZE_LIMIT_BYTES } from '../scripts/build-size.mjs';

test('build size guard measures dist + prod deps and fails over the safe limit', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-build-size-'));
  try {
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist', 'index.html'), Buffer.alloc(1000));
    fs.mkdirSync(path.join(root, 'node_modules', 'tiny-dep'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', 'tiny-dep', 'index.js'), Buffer.alloc(2000));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { 'tiny-dep': '1.0.0' } }));
    assert.equal(dirSizeBytes(path.join(root, 'dist')), 1000);
    const ok = measureBuildSize(root, 10_000);
    assert.equal(ok.distBytes, 1000);
    assert.ok(ok.prodDepsBytes >= 2000);
    assert.equal(ok.ok, true);
    const over = measureBuildSize(root, 1500);
    assert.equal(over.ok, false);
    assert.ok(BUILD_SIZE_LIMIT_BYTES < 250 * 1024 * 1024);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
