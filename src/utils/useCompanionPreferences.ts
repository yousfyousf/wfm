import { useCallback, useEffect, useRef, useState } from 'react';
import {
  COMPANION_PREFS_STORAGE_KEY,
  CompanionPreferences,
  loadCompanionPreferences,
  saveCompanionPreferences,
  subscribeCompanionPreferences,
} from './companionConfig';

export type CompanionPrefsUpdater =
  | CompanionPreferences
  | ((prev: CompanionPreferences) => CompanionPreferences);

/**
 * Shared companion preferences for any component (Settings, floating companion, previews).
 * Every instance stays in sync in the same page and across browser tabs.
 */
export function useCompanionPreferences(): [
  CompanionPreferences,
  (updater: CompanionPrefsUpdater) => CompanionPreferences,
] {
  const [prefs, setPrefs] = useState<CompanionPreferences>(() => loadCompanionPreferences());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    const unsubscribe = subscribeCompanionPreferences((next) => {
      prefsRef.current = next;
      setPrefs(next);
    });

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === COMPANION_PREFS_STORAGE_KEY) {
        const fresh = loadCompanionPreferences();
        prefsRef.current = fresh;
        setPrefs(fresh);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }

    // Pick up any change made between the first render and this effect.
    const latest = loadCompanionPreferences();
    prefsRef.current = latest;
    setPrefs(latest);

    return () => {
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }, []);

  const update = useCallback((updater: CompanionPrefsUpdater): CompanionPreferences => {
    const next = typeof updater === 'function' ? updater(prefsRef.current) : updater;
    // Saved outside any React updater so subscribers are never notified mid-render.
    const saved = saveCompanionPreferences(next);
    prefsRef.current = saved;
    setPrefs(saved);
    return saved;
  }, []);

  return [prefs, update];
}
