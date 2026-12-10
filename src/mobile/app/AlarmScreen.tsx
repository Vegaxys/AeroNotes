import { useEffect, useState } from 'react'
import { getLocale, t } from '@shared/i18n'
import { ALARM_SNOOZE_MINUTES, displayedTime, findEntry, isDone, refOfKey } from '@shared/reminders'
import { useNotesStore } from '@renderer/state/useNotesStore'
import { IconAlarm, IconCheck, IconClock } from '@renderer/icons'
import { dismissAlarm } from '../platform/reminderNotifications'

const DEFAULT_SNOOZE_MINUTES = 10

const minutesLabel = (minutes: number): string => (minutes === 60 ? t('alarm.hour') : t('alarm.minutes', { n: minutes }))

interface AlarmScreenProps {
  /** `reminderKey` of the reminder ringing. */
  alarmKey: string
  onClose: () => void
  onOpenNote: (noteId: string) => void
}

/**
 * The full-screen alarm (Figma A8), shown when an alarm opens the app — over
 * the lock screen if need be. Android plays the sound and vibrates (an
 * insistent notification) until this screen gets its answer: two 64 dp
 * buttons in the thumb zone, the final one (« C'est fait ») at the very
 * bottom and apart from the snooze, whose length is one tap above it.
 */
export function AlarmScreen({ alarmKey, onClose, onOpenNote }: AlarmScreenProps): React.JSX.Element | null {
  const notes = useNotesStore((s) => s.notes)
  const folders = useNotesStore((s) => s.folders)
  const [snooze, setSnooze] = useState(DEFAULT_SNOOZE_MINUTES)
  const entry = findEntry(notes, refOfKey(alarmKey))
  const gone = notes.length > 0 && (!entry || isDone(entry.reminder))

  // Done or deleted meanwhile (on the PC, say): nothing left to ring for.
  useEffect(() => {
    if (!gone) return
    dismissAlarm(alarmKey)
    onClose()
  }, [gone, alarmKey, onClose])

  if (!entry || gone) return null

  const answer = (action: () => void): void => {
    action()
    dismissAlarm(alarmKey)
    onClose()
  }
  const { at } = displayedTime(entry.reminder)
  const locale = getLocale()
  const time = new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const day = new Date(at).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const folder = folders.find((f) => f.id === entry.note.folderId)?.name
  const context = entry.lineId ? [entry.note.title || t('note.untitled'), folder] : [folder]

  return (
    <div className="safe-top safe-bottom fixed inset-0 z-50 flex flex-col bg-gradient-to-b from-[#2b3a63] via-m-bg to-m-bg px-4 pb-4">
      <div className="flex flex-1 flex-col items-center justify-center gap-2">
        <div className="alarm-rings mb-6 flex h-[104px] w-[104px] items-center justify-center rounded-full bg-accent/35 text-m-text">
          <IconAlarm width={44} height={44} />
        </div>
        <p className="text-[76px] leading-none font-bold tracking-tight">{time}</p>
        <p className="text-[15px] text-m-muted first-letter:uppercase">{day}</p>
        <div className="mt-8 w-full rounded-[20px] border border-white/10 bg-m-surface/80 px-4 py-4 text-center">
          <p className="truncate text-xl font-semibold">{entry.text || t('note.untitled')}</p>
          <p className="truncate pt-0.5 text-sm text-m-muted">{context.filter(Boolean).join(' · ')}</p>
          <button
            type="button"
            onClick={() => answer(() => onOpenNote(entry.noteId))}
            className="press mt-2 min-h-12 px-4 text-sm font-medium text-accent"
          >
            {t('alarm.openNote')}
          </button>
        </div>
      </div>

      <div className="flex justify-center gap-2 pb-4">
        {ALARM_SNOOZE_MINUTES.map((minutes) => (
          <button
            key={minutes}
            type="button"
            aria-pressed={snooze === minutes}
            onClick={() => setSnooze(minutes)}
            className={`press min-h-11 rounded-full border px-4 text-sm ${
              snooze === minutes ? 'border-accent bg-accent/20 text-accent' : 'border-transparent bg-m-surface text-m-text'
            }`}
          >
            {minutesLabel(minutes)}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => answer(() => window.aeronotes.snoozeReminder(entry.noteId, Date.now() + snooze * 60_000, entry.lineId))}
        className="press flex h-16 w-full items-center justify-center gap-2.5 rounded-full bg-m-raised text-[17px] font-medium"
      >
        <IconClock width={22} height={22} />
        {t('alarm.snoozeFor', { duration: minutesLabel(snooze) })}
      </button>
      <button
        type="button"
        onClick={() => answer(() => window.aeronotes.completeReminder(entry.noteId, entry.lineId))}
        className="press mt-3 flex h-16 w-full items-center justify-center gap-2.5 rounded-full bg-accent text-[17px] font-medium text-m-bg"
      >
        <IconCheck width={22} height={22} />
        {t('alarm.done')}
      </button>
    </div>
  )
}
