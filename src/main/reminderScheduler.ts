import { fireTime } from '@shared/reminders'
import { notesStore } from './store/notesStore'
import { showReminderToast } from './windows/reminderToastWindow'

/**
 * How often due reminders are looked for. Polling rather than one timer per
 * note: it survives sleep/wake and system clock changes, and 30 s of lag on a
 * reminder is invisible (same reasoning as the fullscreen watcher).
 */
const POLL_INTERVAL_MS = 30_000

/**
 * Shows the AeroNotes notification for every reminder whose time has come
 * (its own time, minus the lead, or the end of its snooze). Reminders that
 * came due while the app was closed are notified once at the next launch (the
 * first sweep below) rather than silently skipped. A notified occurrence is
 * marked so no other PC notifies it again; the phone schedules its own
 * notifications with Android and does not read this mark.
 */
export function startReminderScheduler(onChanged: () => void): void {
  const sweep = (): void => {
    const now = Date.now()
    let fired = false
    for (const note of notesStore.getAll()) {
      const reminder = note.reminder
      if (note.deletedAt || !reminder || reminder.notifiedAt !== undefined) continue
      const due = fireTime(reminder)
      if (due === undefined || due > now) continue
      notesStore.markReminderNotified(note.id, now)
      showReminderToast(note.id)
      fired = true
    }
    if (fired) onChanged()
  }

  sweep()
  setInterval(sweep, POLL_INTERVAL_MS)
}
