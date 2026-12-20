// FIRST import: sets the UI locale before store modules render any string.
import './bootstrapLocale'
import { app, BrowserWindow, globalShortcut, Menu } from 'electron'
import { startFullscreenWatcher } from './fullscreenWatcher'
import { startReminderScheduler } from './reminderScheduler'
import { registerBlockHandlers } from './ipc/blockHandlers'
import { registerImageHandlers } from './ipc/imageHandlers'
import { broadcastNotes, broadcastReminder, registerNotesHandlers } from './ipc/notesHandlers'
import { registerOverlayHandlers } from './ipc/overlayHandlers'
import { registerSettingsHandlers } from './ipc/settingsHandlers'
import { registerShellHandlers } from './ipc/shellHandlers'
import { registerSyncHandlers } from './ipc/syncHandlers'
import { registerWindowDragHandlers } from './ipc/windowDragHandlers'
import { initSync } from './sync/syncEngine'
import { registerImageProtocol } from './protocols/imageProtocol'
import { applyWindowSecurityPolicy } from './security'
import { applyLaunchAtStartup } from './startup'
import { notesStore } from './store/notesStore'
import { settingsStore } from './store/settingsStore'
import { createTray } from './tray'
import { createOverlayWindow } from './windows/overlayWindow'
import { registerReminderToastHandlers } from './windows/reminderToastWindow'
import { registerAlarmHandlers } from './windows/alarmWindow'
import { markAppEnding, reopenNotesFromLastSession } from './windows/noteWindowRegistry'

let overlayWindow: BrowserWindow | null = null
let tray: ReturnType<typeof createTray> | null = null

/** How often trashed notes past their 30-day TTL are swept away. */
const TRASH_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000

/** Sweeps now and then periodically — long sessions must not accumulate trash. */
function startTrashSweeper(): void {
  const sweep = (): void => {
    if (notesStore.purgeExpiredTrash().length > 0) broadcastNotes()
  }
  sweep()
  setInterval(sweep, TRASH_SWEEP_INTERVAL_MS)
}

/**
 * macOS: the app lives in the menu bar, like it lives in the tray on Windows,
 * so no Dock icon and no ⌘-Tab entry. Its application menu is kept for the
 * shortcuts text fields need (⌘C, ⌘V, ⌘Z…), which only work through it.
 * Electron's default menu would also map ⌘R (reload) and ⌘W (close) to the
 * focused window, the dock included: only the app and Edit menus are kept.
 */
function setUpMacApp(): void {
  if (process.platform !== 'darwin') return
  app.dock?.hide()
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]))
}

app.whenReady().then(() => {
  setUpMacApp()
  // Windows groups the app's windows and attributes its notifications to this
  // id (reminders use AeroNotes' own window, but the tray and taskbar still do).
  app.setAppUserModelId('com.aeronotes.app')
  // Before the first window exists: the policy is installed through
  // `web-contents-created`, which only sees windows created after it.
  applyWindowSecurityPolicy()
  registerImageProtocol()
  registerOverlayHandlers(() => overlayWindow)
  registerNotesHandlers()
  registerSettingsHandlers(() => overlayWindow)
  registerShellHandlers()
  registerImageHandlers()
  registerBlockHandlers()
  registerReminderToastHandlers()
  registerAlarmHandlers()
  registerWindowDragHandlers()
  // Re-assert the login item on every launch so the registry entry tracks the
  // persisted setting even across reinstalls or manual registry cleanups.
  applyLaunchAtStartup(Boolean(settingsStore.get().launchAtStartup))
  registerSyncHandlers()
  overlayWindow = createOverlayWindow()
  reopenNotesFromLastSession(broadcastNotes)
  tray = createTray(() => overlayWindow)
  startFullscreenWatcher(() => overlayWindow)
  startTrashSweeper()
  startReminderScheduler(broadcastReminder)
  initSync()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      overlayWindow = createOverlayWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

/**
 * Last chance to save: the open post-its stay marked as open (reopened on the
 * next launch) and pending writes, such as a note just moved, reach the disk.
 */
function saveBeforeAppEnds(): void {
  markAppEnding()
  notesStore.flush()
}

app.on('before-quit', saveBeforeAppEnds)

// Windows does not emit `before-quit` when it shuts down, restarts or logs the
// user off; every window gets `session-end` instead, before the process is killed.
app.on('browser-window-created', (_event, window) => {
  window.on('session-end', saveBeforeAppEnds)
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  // Windows are closed by now: saves what their closing changed (a blank quick
  // capture purged), which the flush in `before-quit` came too early for.
  notesStore.flush()
})
