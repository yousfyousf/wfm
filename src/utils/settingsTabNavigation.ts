export type SettingsModalTabId = 'appearance' | 'tools';

export interface SettingsTabNavigationState {
  activeTab: SettingsModalTabId;
  history: SettingsModalTabId[];
}

export function createSettingsTabNavigation(
  initialTab: SettingsModalTabId
): SettingsTabNavigationState {
  return { activeTab: initialTab, history: [] };
}

export function selectSettingsTab(
  state: SettingsTabNavigationState,
  tab: SettingsModalTabId
): SettingsTabNavigationState {
  if (state.activeTab === tab) return state;
  return {
    activeTab: tab,
    history: [...state.history, state.activeTab],
  };
}

export function goBackSettingsTab(
  state: SettingsTabNavigationState
): SettingsTabNavigationState {
  if (state.history.length === 0) return state;
  return {
    activeTab: state.history[state.history.length - 1],
    history: state.history.slice(0, -1),
  };
}

export function closeSettingsModal(onClose: () => void): void {
  onClose();
}
