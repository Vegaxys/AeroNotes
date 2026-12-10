import { fireTime, reminderEntries } from '@shared/reminders'
import { notesStore } from './store/notesStore'
import { showReminderToast } from './windows/reminderToastWindow'
import { showAlarm } from './windows/alarmWindow'
import { refreshTrayBadge } from './trayBadge'

/**
 * How often due reminders are looked for. Polling rather than one timer per
 * note: it survives sleep/wake and system clock changes, and 30 s of lag on a
 * reminder is invisible (same reasoning as the fullscreen watcher).
 */
const POLL_INTERVAL_MS = 30_000

/**
 * Rings every reminder whose time has come (its own time, minus the lead, or
 * the end of its snooze): notes' own and checklist lines'. An alarm opens the
 * alarm window, any other the AeroNotes notification. Reminders that came due
 * while the app was closed ring once at the next launch (the first sweep
 * below) rather than being silently skipped. A rung occurrence is marked so
 * no other PC rings it again; the phone schedules its own alarms with Android
 * and does not read this mark.
 *
 * @param onChanged Called with the note and line of each reminder just marked,
 * so the windows (and a line's open editors) learn about the mark.
 */
export function startReminderScheduler(onChanged: (noteId: string, lineId?: string) => void): void {
  const sweep = (): void => {
    const now = Date.now()
    for (const entry of reminderEntries(notesStore.getAll())) {
      if (entry.reminder.notifiedAt !== undefined) continue
      const due = fireTime(entry.reminder)
      if (due === undefined || due > now) continue
      if (!notesStore.markReminderNotified(entry.noteId, now, entry.lineId)) continue
      onChanged(entry.noteId, entry.lineId)
      if (entry.reminder.alarm) showAlarm(entry.key)
      else showReminderToast(entry.key)
    }
    // Time alone makes reminders late: the badge follows the clock too.
    refreshTrayBadge()
  }

  sweep()
  setInterval(sweep, POLL_INTERVAL_MS)
}
