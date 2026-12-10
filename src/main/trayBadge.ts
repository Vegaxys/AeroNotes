import { nativeImage, type NativeImage, type Tray } from 'electron'
import { t } from '@shared/i18n'
import { isOverdue, reminderEntries } from '@shared/reminders'
import { notesStore } from './store/notesStore'

/** Red of the dot, as the dock's overdue chips. */
const DOT_RGB = [0xef, 0x44, 0x44] as const

let tray: Tray | null = null
let baseIcon: NativeImage | null = null
let dottedIcon: NativeImage | null = null
let shownCount = -1

/** The tray icon with a red dot in its bottom-right corner (drawn once, on the bitmap). */
function withDot(icon: NativeImage): NativeImage {
  const { width, height } = icon.getSize()
  const bitmap = Buffer.from(icon.toBitmap())
  const radius = Math.max(2.5, width * 0.22)
  const cx = width - radius - 0.5
  const cy = height - radius - 0.5
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      if (distance > radius + 0.5) continue
      // Soft edge over one pixel; toBitmap is BGRA.
      const coverage = Math.min(1, radius + 0.5 - distance)
      const i = (y * width + x) * 4
      bitmap[i] = Math.round(DOT_RGB[2] * coverage + bitmap[i] * (1 - coverage))
      bitmap[i + 1] = Math.round(DOT_RGB[1] * coverage + bitmap[i + 1] * (1 - coverage))
      bitmap[i + 2] = Math.round(DOT_RGB[0] * coverage + bitmap[i + 2] * (1 - coverage))
      bitmap[i + 3] = Math.max(bitmap[i + 3], Math.round(255 * coverage))
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width, height })
}

/** The tray whose icon shows the badge, with its plain icon. */
export function attachTrayBadge(target: Tray, icon: NativeImage): void {
  tray = target
  baseIcon = icon
  dottedIcon = withDot(icon)
  shownCount = -1
  refreshTrayBadge()
}

/**
 * Feature #19 of the reminders: a red dot on the tray icon while reminders
 * are overdue, and their count in its tooltip, so they are seen with the
 * dock hidden. Cheap enough to run after every change of the notes.
 */
export function refreshTrayBadge(): void {
  if (!tray || tray.isDestroyed() || !baseIcon || !dottedIcon) return
  const now = Date.now()
  const count = reminderEntries(notesStore.getAll()).filter((entry) => isOverdue(entry.reminder, now)).length
  if (count === shownCount) return
  shownCount = count
  // A template image is drawn in one color by macOS: the red dot would come
  // out black. The menu bar shows the count as text next to the icon instead.
  if (process.platform === 'darwin') tray.setTitle(count > 0 ? String(count) : '')
  else tray.setImage(count > 0 ? dottedIcon : baseIcon)
  tray.setToolTip(count > 0 ? t('tray.remindersDue', { count }) : 'AeroNotes')
}
