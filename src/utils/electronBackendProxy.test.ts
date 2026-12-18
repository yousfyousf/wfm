import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Regression guard (2.0.87): the Electron backend-request proxy forwards
// only an allowlist of headers. 'x-device-secret' was missing, so on
// Windows every request that proves the approved device — sync-session
// renewal, approval status, linked-device entry, password set/change —
// reached the server without the secret and failed device_secret_invalid.
// Every X-* header the client code sends must be in that allowlist.

function forwardedHeaderAllowlist(): Set<string> {
  const main = fs.readFileSync(
    path.resolve(process.cwd(), 'desktop-electron', 'main.cjs'),
    'utf8'
  );
  const block = main.match(
    /ALLOWED_FORWARDED_HEADER_KEYS\s*=\s*new Set\(\[([\s\S]*?)\]\)/
  );
  assert.ok(block, 'ALLOWED_FORWARDED_HEADER_KEYS not found in main.cjs');
  const keys = new Set<string>();
  for (const m of block[1].matchAll(/'([^']+)'/g)) keys.add(m[1].toLowerCase());
  return keys;
}

function clientSentXHeaders(): Set<string> {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        const source = fs.readFileSync(full, 'utf8');
        for (const m of source.matchAll(/['"](X-[A-Za-z-]+)['"]\s*:/g)) {
          found.add(m[1].toLowerCase());
        }
      }
    }
  };
  walk(path.resolve(process.cwd(), 'src'));
  return found;
}

test('Electron proxy forwards x-device-secret (approved-device proof)', () => {
  assert.ok(forwardedHeaderAllowlist().has('x-device-secret'));
});

test('Electron proxy forwards every X-* header the client sends', () => {
  const allowlist = forwardedHeaderAllowlist();
  const sent = clientSentXHeaders();
  assert.ok(sent.size > 0, 'expected to find client X-* headers');
  for (const header of sent) {
    assert.ok(
      allowlist.has(header),
      `client sends ${header} but the Electron proxy drops it`
    );
  }
});
