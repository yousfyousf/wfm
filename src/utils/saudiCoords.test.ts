import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isInsideSaudi, normalizeSaudiCoords } from './saudiCoords';

test('saudi coords: correct pair inside Saudi is untouched', () => {
  // Al Ghazalah area.
  assert.deepEqual(normalizeSaudiCoords(27.1327, 41.1424), {
    lat: 27.1327, lng: 41.1424, corrected: false, insideSaudi: true,
  });
});

test('saudi coords: swapped pair (another country) is corrected and flagged', () => {
  assert.deepEqual(normalizeSaudiCoords(41.1424, 27.1327), {
    lat: 27.1327, lng: 41.1424, corrected: true, insideSaudi: true,
  });
});

test('saudi coords: outside both ways is left as-is, not silently moved', () => {
  const r = normalizeSaudiCoords(51.5074, -0.1278); // London
  assert.equal(r.lat, 51.5074);
  assert.equal(r.lng, -0.1278);
  assert.equal(r.corrected, false);
  assert.equal(r.insideSaudi, false);
});

test('saudi coords: manual confirmed coordinate is never auto-corrected', () => {
  const r = normalizeSaudiCoords(41.1424, 27.1327, { manual: true });
  assert.equal(r.lat, 41.1424);
  assert.equal(r.lng, 27.1327);
  assert.equal(r.corrected, false);
});

test('saudi coords: bounds edges', () => {
  assert.equal(isInsideSaudi(16, 34.5), true);
  assert.equal(isInsideSaudi(32.5, 55.7), true);
  assert.equal(isInsideSaudi(32.6, 45), false);
  assert.equal(isInsideSaudi(24, 34.4), false);
});
