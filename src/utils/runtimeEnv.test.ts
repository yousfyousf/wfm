import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GITHUB_PYTHON_SOURCE_URL,
  GITHUB_RELEASES_URL,
  getAppDownloadLinks,
  isStandaloneApp,
} from './runtimeEnv';

test('web server version keeps the Express download routes', () => {
  const win = { location: { protocol: 'https:' } };
  assert.equal(isStandaloneApp(win), false);
  assert.deepEqual(getAppDownloadLinks(win), {
    exe: '/api/download-exe',
    apk: '/api/download-apk',
    pythonZip: '/api/python-zip',
    external: false,
  });
});

test('installed Windows app (Electron) links to GitHub releases', () => {
  const win = { location: { protocol: 'file:' }, electronPlatform: { isElectron: true } };
  assert.equal(isStandaloneApp(win), true);
  const links = getAppDownloadLinks(win);
  assert.equal(links.exe, GITHUB_RELEASES_URL);
  assert.equal(links.apk, GITHUB_RELEASES_URL);
  assert.equal(links.pythonZip, GITHUB_PYTHON_SOURCE_URL);
  assert.equal(links.external, true);
});

test('file:// pages and Android (Capacitor) count as standalone', () => {
  assert.equal(isStandaloneApp({ location: { protocol: 'file:' } }), true);
  assert.equal(
    isStandaloneApp({
      location: { protocol: 'https:' },
      Capacitor: { isNativePlatform: () => true },
    }),
    true
  );
});

test('no window (Node/SSR) is not standalone', () => {
  assert.equal(isStandaloneApp(undefined), false);
  assert.equal(getAppDownloadLinks(undefined).external, false);
});
