import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('map wheel zooms map only, never scrolls page (native non-passive listener)', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/components/SatelliteMeterMap.tsx'), 'utf-8');
  assert.ok(src.includes("addEventListener('wheel', onWheelNative, { passive: false })"),
    'native non-passive wheel listener (React onWheel is passive, cannot preventDefault)');
  assert.ok(src.includes('e.preventDefault()'), 'page scroll prevented');
  assert.ok(!src.includes('onWheel={'), 'no React onWheel handler left');
});
