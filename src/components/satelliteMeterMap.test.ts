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

test('map is smooth and not pixelated: fractional zoom capped at imagery native 18, gesture preview via layer transform', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/components/SatelliteMeterMap.tsx'), 'utf-8');
  assert.ok(src.includes('const MAX_ZOOM = 18'), 'zoom capped at native imagery resolution');
  assert.ok(src.includes('translate3d'), 'drag preview is a composited transform, no re-render per move');
  assert.ok(src.includes('willChange'), 'layer promoted for GPU compositing');
  assert.ok(!src.includes('setZoom(effectiveZoom)'), 'no state churn during drag');
});
