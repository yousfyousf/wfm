import test from 'node:test';
import assert from 'node:assert/strict';
import { installScrollPerfGuard, SCROLLING_CLASS } from './scrollPerf';

test('scroll guard tags html while scrolling and clears after idle', async () => {
  const listeners = new Map<string, Array<() => void>>();
  const classes = new Set<string>();
  const target = {
    addEventListener: (type: string, fn: () => void) =>
      listeners.set(type, [...(listeners.get(type) || []), fn]),
    removeEventListener: (type: string, fn: () => void) =>
      listeners.set(type, (listeners.get(type) || []).filter((f) => f !== fn)),
  };
  const root = {
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
    },
  };
  const uninstall = installScrollPerfGuard(target as never, root);
  (listeners.get('scroll') || []).forEach((fn) => fn());
  // rAF in node test env may be absent -> class added synchronously or next frame
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(classes.has(SCROLLING_CLASS));
  await new Promise((r) => setTimeout(r, 220));
  assert.ok(!classes.has(SCROLLING_CLASS));
  uninstall();
  assert.equal((listeners.get('scroll') || []).length, 0);
});
