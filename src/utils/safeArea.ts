import { SafeAreaInsets, ZERO_SAFE_AREA, normalizeSafeAreaInsets } from './inAppAssistantLogic';

/**
 * Reads the device Safe Area (notch, rounded corners, home indicator) through a hidden probe
 * that uses env(safe-area-inset-*). Returns zeros where unsupported (desktop, tests).
 */
export function readSafeAreaInsets(): SafeAreaInsets {
  if (typeof document === 'undefined' || !document.body) return ZERO_SAFE_AREA;
  let probe: HTMLDivElement | null = null;
  try {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = [
      'position:fixed',
      'left:0',
      'top:0',
      'width:0',
      'height:0',
      'visibility:hidden',
      'pointer-events:none',
      'padding-top:env(safe-area-inset-top, 0px)',
      'padding-right:env(safe-area-inset-right, 0px)',
      'padding-bottom:env(safe-area-inset-bottom, 0px)',
      'padding-left:env(safe-area-inset-left, 0px)',
    ].join(';');
    document.body.appendChild(probe);
    const style = window.getComputedStyle(probe);
    return normalizeSafeAreaInsets({
      top: parseFloat(style.paddingTop),
      right: parseFloat(style.paddingRight),
      bottom: parseFloat(style.paddingBottom),
      left: parseFloat(style.paddingLeft),
    });
  } catch {
    return ZERO_SAFE_AREA;
  } finally {
    if (probe && probe.parentNode) probe.parentNode.removeChild(probe);
  }
}
