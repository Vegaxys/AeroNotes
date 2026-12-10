import type { BrowserWindow } from 'electron'

/**
 * Shows a floating window on every macOS Space, so it appears where the user
 * is instead of pulling them to the Space it was created on. `overFullScreen`
 * also draws it over an app in fullscreen (a Space of its own on a Mac): right
 * for an alarm or a capture the user summoned, wrong for the dock, which stays
 * out of a fullscreen video like the Windows fullscreen watcher makes it do.
 *
 * The app is a menu bar agent with no Dock icon (see `index.ts`), so the
 * process-type switch Electron makes by default, which hides the window and
 * blinks the Dock on every call, is skipped. No effect on Windows.
 */
export function showOnAllSpaces(window: BrowserWindow, overFullScreen: boolean): void {
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: overFullScreen, skipTransformProcessType: true })
}
