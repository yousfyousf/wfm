import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERACTION_SOUND_NOTES,
  hasUserInteractedForAudio,
  installInteractionSoundUnlock,
  playInteractionSound,
  resetInteractionSoundsForTests,
} from './interactionSounds';
import {
  NOTIF_SOUND_STORAGE_KEY,
  loadNotifSoundEnabled,
  saveNotifSoundEnabled,
} from './communityNotifications';

class FakeOscillator {
  type = 'sine';
  frequency = {
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
  };
  connect() {}
  start() {}
  stop() {}
}
class FakeGain {
  gain = {
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
  };
  connect() {}
}
class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  destination = {};
  oscillators = 0;
  async resume() {
    this.state = 'running';
  }
  createOscillator() {
    this.oscillators += 1;
    return new FakeOscillator();
  }
  createGain() {
    return new FakeGain();
  }
}

function installFakeWindow() {
  const listeners = new Map<string, Array<() => void>>();
  const storage = new Map<string, string>();
  const ctx = new FakeAudioContext();
  const fakeWindow = {
    AudioContext: class extends FakeAudioContext {
      constructor() {
        super();
        Object.assign(this, ctx);
        return ctx as never;
      }
    },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    },
    addEventListener: (type: string, fn: () => void) => {
      listeners.set(type, [...(listeners.get(type) || []), fn]);
    },
  };
  (globalThis as Record<string, unknown>).window = fakeWindow;
  return {
    ctx,
    storage,
    fire: (type: string) => (listeners.get(type) || []).forEach((fn) => fn()),
  };
}

test('interaction sounds: silent before first interaction, play after, mute persists', () => {
  const env = installFakeWindow();
  resetInteractionSoundsForTests();
  try {
    installInteractionSoundUnlock();
    assert.equal(hasUserInteractedForAudio(), false);
    assert.equal(playInteractionSound('like'), false);
    assert.equal(env.ctx.oscillators, 0);

    env.fire('pointerdown');
    assert.equal(hasUserInteractedForAudio(), true);
    assert.equal(playInteractionSound('like'), true);
    assert.equal(env.ctx.oscillators, INTERACTION_SOUND_NOTES.like.length);
    // Throttle: immediate repeat of same kind is dropped.
    assert.equal(playInteractionSound('like'), false);
    assert.equal(playInteractionSound('comment'), true);

    // Mute uses the persisted notification-sound toggle.
    saveNotifSoundEnabled(false);
    assert.equal(env.storage.get(NOTIF_SOUND_STORAGE_KEY), '0');
    assert.equal(loadNotifSoundEnabled(), false);
    assert.equal(playInteractionSound('post'), false);
    saveNotifSoundEnabled(true);
    assert.equal(loadNotifSoundEnabled(), true);
    assert.equal(playInteractionSound('post'), true);
    assert.equal(playInteractionSound('message'), true);
  } finally {
    delete (globalThis as Record<string, unknown>).window;
    resetInteractionSoundsForTests();
  }
});

test('every interaction kind is locally generated notes, no audio files', () => {
  for (const kind of ['like', 'comment', 'post', 'message', 'pop'] as const) {
    const notes = INTERACTION_SOUND_NOTES[kind];
    assert.ok(notes.length >= 1 && notes.length <= 3, kind);
    for (const note of notes) {
      assert.ok(note.from > 100 && note.to > 100 && note.durationMs <= 250, kind);
      assert.ok(note.gain <= 0.06, kind);
    }
  }
});
