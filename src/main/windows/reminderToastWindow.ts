import { join } from 'path'
import { BrowserWindow, ipcMain, screen } from 'electron'
import { IPC_CHANNELS } from '@shared/ipcChannels'
import { showOnAllSpaces } from './allSpaces'

/** Window width: the 360 px card plus room for its shadow. */
const WIDTH = 380
/** Gap between the window and the corner of the work area (above the taskbar). */
const MARGIN = 8

let toastWindow: BrowserWindow | null = null
let loaded = false
/**
 * Keys (`reminderKey`) of the reminders the toast shows, oldest first. The
 * renderer drops the ones done or snoozed meanwhile.
 */
let items: string[] = []

function sendItems(): void {
  if (toastWindow && !toastWindow.isDestroyed() && loaded) {
    toastWindow.webContents.send(IPC_CHANNELS.REMINDER_TOAST_ITEMS, items)
  }
}

function createToastWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: WIDTH,
    height: 1,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    // Clickable but never activated: a reminder must not steal the keyboard
    // from whatever the user is typing in (or playing).
    focusable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })
  // Above note windows pinned on top and above the dock overlay.
  window.setAlwaysOnTop(true, 'screen-saver')
  showOnAllSpaces(window, true)
  window.webContents.on('did-finish-load', () => {
    loaded = true
    sendItems()
  })
  window.on('closed', () => {
    toastWindow = null
    loaded = false
    items = []
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) void window.loadURL(`${rendererUrl}/reminder.html`)
  else void window.loadFile(join(__dirname, '../renderer/reminder.html'))
  return window
}

/**
 * AeroNotes' own notification, in the bottom-right corner of the primary
 * screen. It replaces the Windows toast because toast action buttons are
 * unreliable from Electron (HANDOFF, lot of 2026-08-27): here Done / Snooze /
 * Open always work. One window stacks every pending reminder; it stays until
 * each one is acted on or closed, and only shows once the renderer has
 * measured its content (see `REMINDER_TOAST_RESIZE`).
 */
export function showReminderToast(key: string): void {
  if (!items.includes(key)) items = [...items, key]
  toastWindow ??= createToastWindow()
  sendItems()
}

export function registerReminderToastHandlers(): void {
  ipcMain.on(IPC_CHANNELS.REMINDER_TOAST_DISMISS, (_event, key: string) => {
    items = items.filter((item) => item !== key)
    sendItems()
  })

  ipcMain.on(IPC_CHANNELS.REMINDER_TOAST_RESIZE, (_event, height: number) => {
    if (!toastWindow || toastWindow.isDestroyed()) return
    if (height <= 0) {
      // Nothing left to show: forget the handled reminders, keep the window for next time.
      items = []
      toastWindow.hide()
      return
    }
    const { workArea } = screen.getPrimaryDisplay()
    const windowHeight = Math.min(Math.ceil(height), workArea.height - 2 * MARGIN)
    toastWindow.setBounds({
      x: workArea.x + workArea.width - WIDTH - MARGIN,
      y: workArea.y + workArea.height - windowHeight - MARGIN,
      width: WIDTH,
      height: windowHeight
    })
    if (!toastWindow.isVisible()) toastWindow.showInactive()
  })
}
