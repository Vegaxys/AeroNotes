import { join } from 'path'
import { BrowserWindow, ipcMain, screen } from 'electron'
import { IPC_CHANNELS } from '@shared/ipcChannels'
import { ALARM_RING_MS } from '@shared/reminders'
import { showReminderToast } from './reminderToastWindow'
import { showOnAllSpaces } from './allSpaces'

/** The 400 px card plus room for its shadow. */
const WIDTH = 440
const HEIGHT = 440

let alarmWindow: BrowserWindow | null = null
let loaded = false
/** Keys of the reminders ringing, oldest first; the window shows the first one. */
let items: string[] = []
/** Per alarm: when it goes quiet and turns into a plain notification. */
const quietTimers = new Map<string, ReturnType<typeof setTimeout>>()

function sendItems(): void {
  if (alarmWindow && !alarmWindow.isDestroyed() && loaded) {
    alarmWindow.webContents.send(IPC_CHANNELS.ALARM_ITEMS, items)
  }
}

function createAlarmWindow(): BrowserWindow {
  // Centred on the screen the user is looking at (where the cursor is).
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const window = new BrowserWindow({
    x: Math.round(workArea.x + (workArea.width - WIDTH) / 2),
    y: Math.round(workArea.y + (workArea.height - HEIGHT) / 2),
    width: WIDTH,
    height: HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      // The alarm must sound without any click first.
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  // Above everything, a borderless fullscreen game included (an exclusive
  // fullscreen one still wins: nothing can draw over it).
  window.setAlwaysOnTop(true, 'screen-saver')
  showOnAllSpaces(window, true)
  window.webContents.on('did-finish-load', () => {
    loaded = true
    sendItems()
    window.show()
    // Focused on purpose, unlike the notification: Enter and Escape answer it.
    window.focus()
  })
  window.on('closed', () => {
    alarmWindow = null
    loaded = false
    items = []
    quietTimers.forEach((timer) => clearTimeout(timer))
    quietTimers.clear()
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) void window.loadURL(`${rendererUrl}/alarm.html`)
  else void window.loadFile(join(__dirname, '../renderer/alarm.html'))
  return window
}

function remove(key: string): void {
  clearTimeout(quietTimers.get(key))
  quietTimers.delete(key)
  items = items.filter((item) => item !== key)
  if (items.length === 0) alarmWindow?.destroy()
  else sendItems()
}

/**
 * Rings a reminder set as an alarm (Figma D5): a focused window in the middle
 * of the screen, above everything, playing the chosen sound until it is
 * answered (the renderer plays it; closing the window stops it). Several
 * alarms queue up and ring one after the other. One left unanswered for
 * `ALARM_RING_MS` goes quiet and stays as a plain AeroNotes notification.
 */
export function showAlarm(key: string): void {
  if (items.includes(key)) return
  items = [...items, key]
  quietTimers.set(
    key,
    setTimeout(() => {
      remove(key)
      showReminderToast(key)
    }, ALARM_RING_MS)
  )
  if (alarmWindow && !alarmWindow.isDestroyed()) {
    sendItems()
    alarmWindow.show()
    alarmWindow.focus()
  } else {
    alarmWindow = createAlarmWindow()
  }
}

export function registerAlarmHandlers(): void {
  ipcMain.on(IPC_CHANNELS.ALARM_ANSWERED, (_event, key: string) => remove(key))
}
