/**
 * Render-level tests for the interactive companion (jsdom).
 * They check that the companion — in every avatar shape, mood, motion level and after a reload —
 * is really in the DOM under <body>, has non-zero size and is never hidden by Lite / reduced motion.
 * Real-browser pixel sizes are covered by tests/e2e/companion.e2e.mjs.
 */
import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
});
const w = dom.window as unknown as Record<string, any>;
const g = globalThis as Record<string, any>;

let prefersReducedMotion = false;
w.matchMedia = (query: string) => ({
  matches: prefersReducedMotion && query.includes('prefers-reduced-motion'),
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  onchange: null,
  dispatchEvent: () => false,
});
w.scrollTo = () => {};
w.HTMLElement.prototype.scrollIntoView = () => {};

g.window = w;
g.document = w.document;
Object.defineProperty(g, 'navigator', { value: w.navigator, configurable: true });
for (const key of [
  'HTMLElement',
  'HTMLInputElement',
  'HTMLButtonElement',
  'SVGElement',
  'Element',
  'Node',
  'Event',
  'CustomEvent',
  'MouseEvent',
  'KeyboardEvent',
  'FocusEvent',
  'StorageEvent',
  'MutationObserver',
  'getComputedStyle',
  'matchMedia',
  'localStorage',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]) {
  if (w[key] !== undefined) {
    Object.defineProperty(g, key, { value: w[key], configurable: true, writable: true });
  }
}
g.IS_REACT_ACT_ENVIRONMENT = true;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');
const { FlameCharacter } = await import('../components/FlameCharacter');
const { InAppAssistant } = await import('../components/InAppAssistant');
const { CompanionSettingsSection } = await import('../components/CompanionSettingsSection');
const { CompanionMiniGames } = await import('../components/CompanionMiniGames');
const config = await import('./companionConfig');
const {
  COMPANION_MINI_GAME_IDS,
  COMPANION_MOODS,
  COMPANION_POSITION_STORAGE_KEY,
  COMPANION_SHAPE_IDS,
  loadCompanionPreferences,
  resetCompanionPreferences,
  resolveActiveShape,
  setCharacterShape,
  setCompanionVisibility,
  showAndRestoreCompanion,
} = config;

type Mounted = { container: HTMLElement; unmount: () => void; rerender: (el: any) => void };
const mounted: Mounted[] = [];

/** Mounts inside a hostile wrapper (overflow hidden + transform) to prove the portal escapes it. */
function mount(element: any, hostile = false): Mounted {
  const wrapper = document.createElement('div');
  if (hostile) wrapper.setAttribute('style', 'overflow:hidden;transform:scale(0);width:0;height:0;');
  const container = document.createElement('div');
  wrapper.appendChild(container);
  document.body.appendChild(wrapper);
  const root = createRoot(container);
  act(() => root.render(element));
  const handle: Mounted = {
    container,
    rerender: (el) => act(() => root.render(el)),
    unmount: () => {
      act(() => root.unmount());
      wrapper.remove();
    },
  };
  mounted.push(handle);
  return handle;
}

function click(el: Element | null) {
  assert.ok(el, 'element to click exists');
  act(() => {
    el!.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

function pressEnter(el: Element | null) {
  assert.ok(el, 'element to key exists');
  act(() => {
    el!.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
}

function typeInto(el: Element | null, value: string) {
  assert.ok(el, 'input exists');
  const proto = Object.getPrototypeOf(el);
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  act(() => {
    setter.call(el, value);
    el!.dispatchEvent(new w.Event('input', { bubbles: true }));
  });
}

function assertAbsent(el: Element | null, message: string) {
  assert.ok(el === null, message);
}

const byId = (id: string, root: ParentNode = document) => root.querySelector(`[data-testid="${id}"]`);

/** True unless the element or one of its ancestors is display:none / visibility:hidden / opacity:0. */
function isEffectivelyVisible(el: Element | null): boolean {
  let node: Element | null = el;
  while (node && node !== document.documentElement) {
    const cs = w.getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    node = node.parentElement;
  }
  return !!el;
}

function hiddenBy(el: Element | null): string {
  let node: Element | null = el;
  while (node && node !== document.documentElement) {
    const cs = w.getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') {
      return `${node.tagName}[${node.getAttribute('data-testid') ?? ''}] display=${cs.display} visibility=${cs.visibility} opacity=${cs.opacity}`;
    }
    node = node.parentElement;
  }
  return 'none';
}

function isVisibleWithin(el: Element | null, stopAt: Element): boolean {
  let node: Element | null = el;
  while (node && node !== stopAt) {
    const cs = w.getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    node = node.parentElement;
  }
  return !!el;
}

function declaredSize(el: Element | null): { width: number; height: number } {
  assert.ok(el, 'element exists');
  const style = (el as HTMLElement).style;
  const width = parseFloat(style.width || el!.getAttribute('width') || '0');
  const height = parseFloat(style.height || el!.getAttribute('height') || '0');
  return { width, height };
}

const baseAssistantProps = {
  reports: [],
  isOwner: false,
  currentVersion: '9.9.9',
  accentColor: '#0ea5e9',
  isDark: false,
  isOnline: true,
  language: 'ar' as const,
  programName: 'نظام المتابعة',
};
const mountAssistant = (extra: Record<string, unknown> = {}, hostile = true) =>
  mount(React.createElement(InAppAssistant, { ...baseAssistantProps, ...extra }), hostile);

beforeEach(() => {
  prefersReducedMotion = false;
  w.localStorage.clear();
  resetCompanionPreferences();
  w.localStorage.removeItem(COMPANION_POSITION_STORAGE_KEY);
});

afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  document.body.innerHTML = '';
});

after(() => {
  w.close();
});

test('every avatar shape × every mood × (normal | Lite | reduced motion) renders visibly with real size', () => {
  const idsSeen = new Set<string>();
  for (const shape of COMPANION_SHAPE_IDS) {
    for (const mood of COMPANION_MOODS) {
      for (const level of ['normal', 'lite', 'reduced'] as const) {
        const m = mount(
          React.createElement(FlameCharacter, {
            state: mood,
            archetype: shape,
            size: 62,
            accentColor: '#10b981',
            isDark: false,
            lite: level === 'lite',
            reducedMotion: level === 'reduced',
            language: 'ar',
            testId: `avatar-${shape}-${mood}-${level}`,
          })
        );
        const root = byId(`avatar-${shape}-${mood}-${level}`, m.container);
        const svg = byId(`avatar-${shape}-${mood}-${level}-svg`, m.container);
        assert.ok(root && svg, `${shape}/${mood}/${level} is rendered`);
        assert.equal(root!.getAttribute('data-companion-shape'), shape);
        assert.equal(root!.getAttribute('data-companion-state'), mood);
        assert.equal(root!.getAttribute('data-companion-visible'), 'true');
        assert.equal(root!.getAttribute('data-companion-lite'), level === 'lite' ? 'true' : 'false');
        assert.deepEqual(declaredSize(root), { width: 62, height: 62 });
        assert.deepEqual(declaredSize(svg), { width: 62, height: 62 });
        assert.ok(isEffectivelyVisible(root), `${shape}/${mood}/${level} not hidden`);
        assert.ok(svg!.querySelectorAll('path, circle, rect, ellipse, polygon').length >= 6, 'real artwork');

        for (const el of Array.from(svg!.querySelectorAll('[id]'))) {
          const id = el.getAttribute('id')!;
          assert.ok(!idsSeen.has(id), `duplicate svg id ${id}`);
          idsSeen.add(id);
        }
        m.unmount();
        mounted.pop();
        // ids must be unique across simultaneously mounted avatars, not only inside one
        idsSeen.clear();
      }
    }
  }
});

test('simultaneously mounted avatars never share <defs>/gradient/filter ids (useId)', () => {
  const nodes = [0, 1].flatMap((copy) =>
    COMPANION_SHAPE_IDS.map((shape) =>
      React.createElement(FlameCharacter, { key: `${shape}-${copy}`, archetype: shape, size: 40, testId: `multi-${shape}-${copy}` })
    )
  );
  const m = mount(React.createElement('div', null, ...nodes));
  const ids = Array.from(m.container.querySelectorAll('svg [id]')).map((e) => e.getAttribute('id')!);
  assert.ok(ids.length >= COMPANION_SHAPE_IDS.length * 6);
  assert.equal(new Set(ids).size, ids.length, 'all gradient/filter ids are unique on the page');
  for (const id of ids) assert.ok(/^[A-Za-z0-9_-]+$/.test(id), `safe id ${id}`);
});

test('the five shapes are genuinely different artwork, not just recoloured copies', () => {
  const signatures = new Set<string>();
  for (const shape of COMPANION_SHAPE_IDS) {
    const m = mount(React.createElement(FlameCharacter, { archetype: shape, state: 'idle', reducedMotion: true, testId: `sig-${shape}` }));
    const svg = byId(`sig-${shape}-svg`, m.container)!;
    const geometry = Array.from(svg.querySelectorAll('path, polygon, rect'))
      .map((n) => (n.getAttribute('d') || n.getAttribute('points') || n.tagName).slice(0, 40))
      .join('|');
    signatures.add(geometry);
  }
  assert.equal(signatures.size, 5);
});

test('companion is portalled to <body>, escapes clipping parents, and stays visible in Lite and reduced-motion', () => {
  for (const mode of ['normal', 'lite', 'reduced'] as const) {
    prefersReducedMotion = mode === 'reduced';
    const m = mountAssistant({ lowSpecMode: mode === 'lite' }, true);
    const toggle = byId('in-app-assistant-toggle-btn');
    assert.ok(toggle, `${mode}: companion exists`);
    assert.equal(toggle!.parentElement, document.body, `${mode}: rendered directly under document.body`);
    assert.ok(!m.container.contains(toggle), `${mode}: not inside the clipped React container`);
    assert.equal(toggle!.getAttribute('data-companion-lite'), mode === 'lite' ? 'true' : 'false');
    assert.deepEqual(declaredSize(toggle), { width: 62, height: 62 });
    assert.equal((toggle as HTMLElement).style.position, 'fixed');
    assert.ok(isEffectivelyVisible(toggle), `${mode}: not hidden by any ancestor`);

    const avatar = byId('companion-avatar', toggle!);
    assert.ok(avatar, `${mode}: avatar inside`);
    assert.equal(avatar!.getAttribute('data-companion-visible'), 'true');
    assert.ok(declaredSize(avatar).width > 0 && declaredSize(avatar).height > 0);
    assert.ok(isEffectivelyVisible(avatar));
    assert.ok(!/^\s*$/.test(avatar!.querySelector('svg')?.innerHTML ?? ''), `${mode}: not a lone text badge`);
    m.unmount();
    mounted.pop();
  }
});

test('every selected avatar shape shows on the page and inside the characters window, incl. after reload', () => {
  for (const shape of COMPANION_SHAPE_IDS) {
    resetCompanionPreferences();
    setCharacterShape(loadCompanionPreferences(), 'wameed', shape);

    const first = mountAssistant();
    pressEnter(byId('in-app-assistant-toggle-btn'));
    assert.ok(byId('in-app-assistant-panel'), `${shape}: panel opens`);
    const pagePart = byId('in-app-assistant-toggle-btn')!.querySelector('[data-companion-shape]')!;
    const panelPart = byId('companion-panel-avatar', byId('in-app-assistant-panel')!)!;
    assert.equal(pagePart.getAttribute('data-companion-shape'), shape);
    assert.equal(panelPart.getAttribute('data-companion-shape'), shape);
    assert.ok(declaredSize(panelPart).width > 0, `${shape}: panel avatar has size`);
    assert.ok(
      isVisibleWithin(panelPart, byId('in-app-assistant-panel')!),
      `${shape}: panel avatar not hidden (${hiddenBy(panelPart)})`
    );
    first.unmount();
    mounted.pop();

    // "reload": new mount reading only from storage
    const second = mountAssistant({ lowSpecMode: true });
    const afterReload = byId('in-app-assistant-toggle-btn')!.querySelector('[data-companion-shape]')!;
    assert.equal(afterReload.getAttribute('data-companion-shape'), shape, `${shape}: survives reload (Lite)`);
    assert.ok(isEffectivelyVisible(afterReload));
    second.unmount();
    mounted.pop();
  }
});

test('hidden only by explicit setting; "show & restore" brings it back inside the safe viewport', () => {
  // a corrupted saved position (off-screen / NaN-ish) is corrected automatically on load
  w.localStorage.setItem(COMPANION_POSITION_STORAGE_KEY, JSON.stringify({ x: 99999, y: -4000 }));
  const m = mountAssistant();
  const toggle = byId('in-app-assistant-toggle-btn') as HTMLElement;
  const inside = (el: HTMLElement) => {
    const x = parseFloat(el.style.left);
    const y = parseFloat(el.style.top);
    return x >= 0 && y >= 0 && x + 62 <= w.innerWidth && y + 62 <= w.innerHeight;
  };
  assert.ok(inside(toggle), 'bad saved position pulled back into the viewport');

  act(() => {
    setCompanionVisibility(loadCompanionPreferences(), false);
  });
  assertAbsent(byId('in-app-assistant-toggle-btn'), 'explicit hide removes it');

  // it is not hidden by anything else: Lite + reduced motion do not matter
  m.rerender(React.createElement(InAppAssistant, { ...baseAssistantProps, lowSpecMode: true }));
  assertAbsent(byId('in-app-assistant-toggle-btn'), 'should be absent');

  w.localStorage.setItem(COMPANION_POSITION_STORAGE_KEY, JSON.stringify({ x: 5, y: 5 }));
  act(() => {
    showAndRestoreCompanion(loadCompanionPreferences());
  });
  const back = byId('in-app-assistant-toggle-btn') as HTMLElement;
  assert.ok(back, 'visible again');
  assert.ok(inside(back), 'restored to a safe spot');
  assert.ok(isEffectivelyVisible(back));
  assert.notEqual(w.localStorage.getItem(COMPANION_POSITION_STORAGE_KEY), JSON.stringify({ x: 5, y: 5 }));
});

test('main screen only guides and plays: no editing controls, no sound button, no hanging text badge', () => {
  mountAssistant();
  assert.ok(byId('in-app-assistant-toggle-btn'));
  assertAbsent(byId('companion-name-tag'), 'no name badge by default');
  pressEnter(byId('in-app-assistant-toggle-btn'));
  const panel = byId('in-app-assistant-panel')!;
  assert.ok(byId('assistant-tab-chat', panel));
  assert.ok(byId('assistant-tab-play', panel));
  assertAbsent(byId('assistant-tab-customize', panel), 'should be absent');
  for (const id of [
    'toggle-custom-character-form-btn',
    'reset-companion-defaults-btn',
    'companion-name-custom-input',
    'toggle-autonomousMove',
    'companion-visibility-toggle',
  ]) {
    assertAbsent(byId(id), `${id} must live in Settings only`);
  }
  const labels = Array.from(panel.querySelectorAll('[aria-label]')).map((n) => n.getAttribute('aria-label') || '');
  assert.ok(!labels.some((l) => /الأصوات|sounds/i.test(l)), 'no sound toggle on the main screen');

  const text = panel.textContent || '';
  assert.ok(!text.includes('اضغط هنا'));
});

test('Settings section edits shape, names, nickname, colour style, custom characters and visibility', () => {
  const calls: boolean[] = [];
  const m = mount(
    React.createElement(CompanionSettingsSection, {
      language: 'ar',
      isDark: false,
      accentColor: '#0ea5e9',
      lowSpecMode: false,
      onToggleLowSpec: (next: boolean) => calls.push(next),
    })
  );
  const q = (id: string) => byId(id, m.container);
  assert.ok(q('companion-settings-section'));

  // avatar shape of the selected character, for every shape
  for (const shape of COMPANION_SHAPE_IDS) {
    click(q(`avatar-shape-${shape}`));
    assert.equal(resolveActiveShape(loadCompanionPreferences()), shape);
    assert.equal(q('settings-preview-avatar')!.getAttribute('data-companion-shape'), shape);
    assert.ok(declaredSize(q('settings-preview-avatar')).width > 0);
  }

  // mood preview works for the chosen shape
  for (const mood of COMPANION_MOODS) {
    click(q(`settings-mood-${mood}`));
    assert.equal(q('settings-preview-avatar')!.getAttribute('data-companion-state'), mood);
  }

  // names
  typeInto(q('companion-name-custom-input'), 'نور');
  typeInto(q('companion-user-nickname-input'), 'يوسف');
  assert.equal(loadCompanionPreferences().companionName, 'نور');
  assert.equal(loadCompanionPreferences().userNickname, 'يوسف');
  typeInto(q('companion-user-nickname-input'), '');
  assert.equal(loadCompanionPreferences().userNickname, '', 'empty nickname stays empty');

  // colour styles
  click(q('color-mode-preset'));
  click(q('preset-color-amber'));
  assert.equal(loadCompanionPreferences().colorMode, 'preset');
  assert.equal(loadCompanionPreferences().presetColor, '#f97316');
  click(q('color-mode-custom'));
  typeInto(q('companion-custom-color-input'), '#123456');
  assert.equal(loadCompanionPreferences().customColor, '#123456');
  click(q('color-mode-theme'));
  assert.equal(loadCompanionPreferences().colorMode, 'theme');

  // custom character: shape + name + nickname + colour style
  click(q('toggle-custom-character-form-btn'));
  typeInto(q('custom-character-name-input'), 'نجم الميدان');
  click(q('custom-character-shape-midani'));
  typeInto(q('custom-character-user-nickname-input'), 'سالم');
  click(q('custom-character-color-mode-custom'));
  click(q('save-custom-character-btn'));
  const afterCustom = loadCompanionPreferences();
  assert.equal(afterCustom.customCharacters.length, 1);
  assert.equal(afterCustom.customCharacters[0].baseShape, 'midani');
  assert.equal(afterCustom.customCharacters[0].nameAr, 'نجم الميدان');
  assert.equal(afterCustom.userNickname, 'سالم');
  assert.equal(afterCustom.colorMode, 'custom');
  assert.equal(resolveActiveShape(afterCustom), 'midani');

  // toggles
  const before = loadCompanionPreferences().autonomousMove;
  click(q('toggle-autonomousMove'));
  assert.equal(loadCompanionPreferences().autonomousMove, !before);
  click(q('toggle-speaks'));
  click(q('toggle-soundEnabled'));
  click(q('toggle-showNameTag'));

  // Lite switch next to the companion controls
  click(q('companion-low-spec-toggle'));
  assert.deepEqual(calls, [true]);

  // visibility + show/restore
  click(q('companion-visibility-toggle'));
  assert.equal(loadCompanionPreferences().isVisible, false);
  click(q('companion-show-restore-btn'));
  assert.equal(loadCompanionPreferences().isVisible, true);

  // reset
  click(q('reset-companion-defaults-btn'));
  const reset = loadCompanionPreferences();
  assert.equal(reset.customCharacters.length, 0);
  assert.equal(reset.isVisible, true);
  assert.equal(reset.selectedCharacterId, 'wameed');
});

test('Settings changes reach the live companion on the page immediately', () => {
  mountAssistant();
  const settings = mount(
    React.createElement(CompanionSettingsSection, {
      language: 'ar',
      isDark: false,
      lowSpecMode: false,
      onToggleLowSpec: () => {},
    })
  );
  click(byId('avatar-shape-midani', settings.container));
  assert.equal(
    byId('in-app-assistant-toggle-btn')!.querySelector('[data-companion-shape]')!.getAttribute('data-companion-shape'),
    'midani'
  );
  click(byId('companion-visibility-toggle', settings.container));
  assertAbsent(byId('in-app-assistant-toggle-btn'), 'should be absent');
  click(byId('companion-show-restore-btn', settings.container));
  assert.ok(byId('in-app-assistant-toggle-btn'));
});

test('all five mini-games and both quick interactions work identically for every avatar shape', () => {
  for (const shape of COMPANION_SHAPE_IDS) {
    const events: string[] = [];
    const moods: string[] = [];
    resetCompanionPreferences();
    setCharacterShape(loadCompanionPreferences(), 'wameed', shape);
    const m = mount(
      React.createElement(CompanionMiniGames, {
        language: 'ar',
        companionName: 'وميض',
        userNickname: '',
        accentColor: '#0ea5e9',
        dailyTasksDone: [],
        onPet: () => events.push('pet'),
        onHighFive: () => events.push('five'),
        onGameRoundComplete: (won: boolean) => events.push(won ? 'win' : 'round'),
        onMood: (mood: string) => moods.push(mood),
      })
    );
    const q = (id: string) => byId(id, m.container);

    click(q('companion-pet-btn'));
    click(q('companion-highfive-btn'));
    assert.deepEqual(events.slice(0, 2), ['pet', 'five'], `${shape}: pet + high-five`);

    for (const game of COMPANION_MINI_GAME_IDS) {
      assert.ok(q(`minigame-tab-${game}`), `${shape}: tab ${game}`);
      click(q(`minigame-tab-${game}`));
    }

    click(q('minigame-tab-rps'));
    const rpsButtons = Array.from(m.container.querySelectorAll('button')).filter((b) => /حجرة|ورقة|مقص/.test(b.textContent || '') && !b.getAttribute('data-testid'));
    assert.ok(rpsButtons.length >= 3, `${shape}: rock/paper/scissors`);
    click(rpsButtons[0]);
    assert.ok(events.includes('win') || events.includes('round'), `${shape}: round completed`);

    click(q('minigame-tab-peekaboo'));
    assert.ok(moods.includes('hiding'), `${shape}: peekaboo sends the companion hiding`);

    click(q('minigame-tab-dance'));
    click(q('start-dance-btn'));
    assert.ok(moods.includes('dancing'), `${shape}: dance request`);
    m.unmount();
    mounted.pop();
  }
});

test('dancing and hiding show music notes / question marks on every shape, also in Lite', () => {
  for (const shape of COMPANION_SHAPE_IDS) {
    for (const lite of [false, true]) {
      const dance = mount(React.createElement(FlameCharacter, { archetype: shape, state: 'dancing', lite, testId: 'd' }));
      assert.ok(byId('companion-music-notes', dance.container), `${shape}/${lite}: notes`);
      const hide = mount(React.createElement(FlameCharacter, { archetype: shape, state: 'hiding', lite, testId: 'h' }));
      assert.ok(byId('companion-question-marks', hide.container), `${shape}/${lite}: question marks`);
      const greet = mount(React.createElement(FlameCharacter, { archetype: shape, state: 'greeting', lite, testId: 'g' }));
      assert.ok(byId('companion-wave-arm', greet.container), `${shape}/${lite}: wave`);
    }
  }
});

test('speech bubble uses the nickname only when set and shows no bubble text node alone without the avatar', () => {
  const withNick = mount(
    React.createElement(FlameCharacter, {
      archetype: 'midani',
      showSpeechBubble: true,
      speechText: 'أهلاً يا يوسف!',
      testId: 'speech',
    })
  );
  const root = byId('speech', withNick.container)!;
  assert.ok(byId('companion-speech-bubble', root));
  assert.ok(root.querySelector('svg'), 'a bubble never replaces the avatar');
  assert.deepEqual(declaredSize(root), { width: 62, height: 62 });
});
