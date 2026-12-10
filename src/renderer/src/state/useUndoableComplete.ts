import { useEffect, useRef, useState } from 'react'
import { armed, isDone, type ReminderEntry } from '@shared/reminders'

/** A tick completes after this delay; ticking again within it cancels. */
const UNDO_DELAY_MS = 3000

/**
 * The completion circle of reminder lists (dock and phone), for a note's
 * reminder or a checklist line's. A tick shows the reminder as done at once
 * but only completes it after 3 s, so a mis-tap is undone by tapping again.
 * On a reminder already done, a tick reopens it. The timer is not cancelled
 * when the row unmounts: leaving the list right after ticking still means
 * « done ».
 */
export function useUndoableComplete(entry: ReminderEntry): { checked: boolean; pending: boolean; toggle: () => void } {
  const [pending, setPending] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { noteId, lineId, reminder } = entry
  const done = isDone(reminder)

  // Completed for real (or moved to its next occurrence, when it repeats):
  // the row may stay on screen, it must not look ticked any more.
  const { at, doneAt } = reminder
  useEffect(() => {
    timer.current = null
    setPending(false)
  }, [at, doneAt])

  const toggle = (): void => {
    if (done) {
      const { doneAt: _done, ...reopened } = reminder
      window.aeronotes.setNoteReminder(noteId, armed(reopened, Date.now()), lineId)
      return
    }
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
      setPending(false)
      return
    }
    setPending(true)
    navigator.vibrate?.(10)
    timer.current = setTimeout(() => window.aeronotes.completeReminder(noteId, lineId), UNDO_DELAY_MS)
  }

  return { checked: done || pending, pending, toggle }
}
