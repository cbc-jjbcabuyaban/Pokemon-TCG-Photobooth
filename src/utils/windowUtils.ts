/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Opens the 2nd Screen / Guest Display in a dedicated, separate OS window
 * (rather than a new browser tab) so the photobooth operator can drag it
 * onto an external monitor, secondary display, or TV screen.
 */
export function openSeparateGuestWindow(customUrl?: string): Window | null {
  if (typeof window === 'undefined') return null;

  const url = customUrl || `${window.location.origin}/display`;

  // Multi-monitor aware window positioning
  const screenW = window.screen.availWidth || 1280;
  const screenH = window.screen.availHeight || 800;

  // Optimized presentation dimensions for secondary monitor / TV display
  const targetWidth = Math.min(1280, Math.max(960, Math.floor(screenW * 0.85)));
  const targetHeight = Math.min(800, Math.max(640, Math.floor(screenH * 0.85)));

  const dualScreenLeft = window.screenLeft !== undefined ? window.screenLeft : (window.screenX ?? 0);
  const dualScreenTop = window.screenTop !== undefined ? window.screenTop : (window.screenY ?? 0);

  const left = Math.floor(dualScreenLeft + (screenW - targetWidth) / 2);
  const top = Math.floor(dualScreenTop + (screenH - targetHeight) / 2);

  // Modern browsers interpret 'popup=yes' along with explicit width/height
  // as an instruction to create a detached standalone window with no tab bar.
  const windowFeatures = [
    `width=${targetWidth}`,
    `height=${targetHeight}`,
    `left=${left}`,
    `top=${top}`,
    'popup=yes',
    'menubar=no',
    'toolbar=no',
    'location=no',
    'status=no',
    'resizable=yes',
    'scrollbars=yes'
  ].join(',');

  try {
    const newWindow = window.open(url, 'PokeBooth_Guest_Display_Window', windowFeatures);
    if (newWindow) {
      newWindow.focus();
      return newWindow;
    }
  } catch (err) {
    console.warn('Popup window blocked, attempting direct window.open:', err);
  }

  // Fallback
  return window.open(url, '_blank', 'noopener,noreferrer');
}
