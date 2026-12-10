import { BrowserWindow, ipcMain, screen, type WebContents } from 'electron'
import { IPC_CHANNELS } from '@shared/ipcChannels'

interface DragStart {
  window: { x: number; y: number }
  cursor: { x: number; y: number }
}

/** Drags in progress, by the renderer that started them. */
const drags = new Map<WebContents, DragStart>()

/**
 * Window dragging driven by the renderer, for the post-its' titlebar on macOS.
 * A CSS drag region there swallows every DOM mouse event, and macOS has no
 * native hook like Windows' WM_NCLBUTTONDBLCLK to get the double-click
 * (collapse) and the right-click (menu) back. The renderer only says « start »
 * and « moved »: positions are read here, in DIPs, from the real cursor, so a
 * scaled display or a fast move that leaves the window changes nothing.
 */
export function registerWindowDragHandlers(): void {
  ipcMain.on(IPC_CHANNELS.WINDOW_DRAG_START, (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return
    const [x, y] = window.getPosition()
    drags.set(event.sender, { window: { x, y }, cursor: screen.getCursorScreenPoint() })
    event.sender.once('destroyed', () => drags.delete(event.sender))
  })

  ipcMain.on(IPC_CHANNELS.WINDOW_DRAG_MOVE, (event) => {
    const drag = drags.get(event.sender)
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!drag || !window || window.isDestroyed()) return
    const cursor = screen.getCursorScreenPoint()
    window.setPosition(drag.window.x + cursor.x - drag.cursor.x, drag.window.y + cursor.y - drag.cursor.y)
  })

  ipcMain.on(IPC_CHANNELS.WINDOW_DRAG_END, (event) => {
    drags.delete(event.sender)
  })
}
