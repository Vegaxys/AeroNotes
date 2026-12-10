import { useEffect, useMemo, useState } from 'react'
import type { AlarmSound, Folder, Note } from '@shared/types'
import { getLocale, t } from '@shared/i18n'
import { ALARM_SNOOZE_MINUTES, addDays, atTime, displayedTime, findEntry, isDone, refOfKey, type ReminderEntry } from '@shared/reminders'
import { playAlarmSound } from '../shared/alarmSound'
import { IconAlarm, IconCheck, IconClock, IconVolume } from '@renderer/icons'

const DEFAULT_SNOOZE_MINUTES = 10

/** A snooze choice of the alarm: a length in minutes, or « tomorrow » (9:00). */
type SnoozeChoice = number | 'tomorrow'

function snoozeLabel(choice: SnoozeChoice): string {
  if (choice === 'tomorrow') return t('reminder.snooze.tomorrow')
  return choice === 60 ? t('alarm.hour') : t('alarm.minutes', { n: choice })
}

const snoozeUntil = (choice: SnoozeChoice, now: number): number =>
  choice === 'tomorrow' ? atTime(addDays(now, 1), 9) : now + choice * 60_000

/** Still to ring: exists, not done, and notified (a snooze moved by another device would clear that). */
const isRinging = (entry: ReminderEntry | undefined): entry is ReminderEntry =>
  Boolean(entry && !isDone(entry.reminder) && entry.reminder.notifiedAt !== undefined)

/**
 * Content of the alarm window (Figma D5): the time, what it is about, the
 * snooze length picked with one click, and two buttons of the same size —
 * the final one (« C'est fait ») in the accent colour. Keyboard first:
 * Enter = done, Escape = snooze. The sound loops until an answer; main
 * silences an unanswered alarm after 5 min and leaves the notification.
 */
export function AlarmApp(): React.JSX.Element | null {
  const [keys, setKeys] = useState<string[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [folders, setFolders] = useState<Folder[]>([])
  const [sound, setSound] = useState<AlarmSound>('chime')
  const [snooze, setSnooze] = useState<SnoozeChoice>(DEFAULT_SNOOZE_MINUTES)

  useEffect(() => {
    void window.aeronotes.getAllNotes().then(setNotes)
    void window.aeronotes.getAllFolders().then(setFolders)
    void window.aeronotes.getSettings().then((settings) => setSound(settings.alarmSound ?? 'chime'))
    const offNotes = window.aeronotes.onNotesChanged(setNotes)
    const offItems = window.aeronotes.onAlarmItems(setKeys)
    return () => {
      offNotes()
      offItems()
    }
  }, [])

  const entries = useMemo(() => keys.map((key) => ({ key, entry: findEntry(notes, refOfKey(key)) })), [keys, notes])
  const current = entries.find(({ entry }) => isRinging(entry))?.entry

  // Done or snoozed meanwhile (from the phone, the dock…): no reason to ring.
  useEffect(() => {
    if (notes.length === 0) return
    entries.filter(({ entry }) => !isRinging(entry)).forEach(({ key }) => window.aeronotes.answerAlarm(key))
  }, [entries, notes.length])

  const currentKey = current?.key
  useEffect(() => {
    if (!currentKey) return
    setSnooze(DEFAULT_SNOOZE_MINUTES)
    return playAlarmSound(sound, { loop: true })
  }, [currentKey, sound])

  useEffect(() => {
    if (!current) return
    const onKeyDown = (event: KeyboardEvent): void => {
      // A focused button answers Enter itself (Tab may have reached « Reporter »).
      if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault()
        window.aeronotes.completeReminder(current.noteId, current.lineId)
        window.aeronotes.answerAlarm(current.key)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        window.aeronotes.snoozeReminder(current.noteId, snoozeUntil(snooze, Date.now()), current.lineId)
        window.aeronotes.answerAlarm(current.key)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [current, snooze])

  if (!current) return null

  const { at } = displayedTime(current.reminder)
  const time = new Date(at).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })
  const folder = folders.find((f) => f.id === current.note.folderId)?.name
  // A line's reminder names its note; a note's own names its folder.
  const context = current.lineId ? [current.note.title || t('note.untitled'), folder] : [folder]
  const choices: SnoozeChoice[] = [...ALARM_SNOOZE_MINUTES, 'tomorrow']

  const done = (): void => {
    window.aeronotes.completeReminder(current.noteId, current.lineId)
    window.aeronotes.answerAlarm(current.key)
  }
  const snoozeNow = (): void => {
    window.aeronotes.snoozeReminder(current.noteId, snoozeUntil(snooze, Date.now()), current.lineId)
    window.aeronotes.answerAlarm(current.key)
  }
  const openNote = (): void => {
    void window.aeronotes.detachNote(current.noteId)
    window.aeronotes.answerAlarm(current.key)
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center p-5 select-none">
      <div className="flex w-[400px] flex-col items-center gap-3 rounded-[22px] border border-white/12 bg-neutral-900/97 px-6 pt-6 pb-4 text-white shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
        <div className="alarm-pulse flex h-16 w-16 items-center justify-center rounded-full bg-accent/25 text-white">
          <IconAlarm className="size-8" />
        </div>
        <p className="text-[52px] leading-none font-bold tracking-tight">{time}</p>
        <p className="max-w-full truncate text-lg font-semibold">{current.text || t('note.untitled')}</p>
        <p className="flex max-w-full items-center gap-1 text-[13px] text-white/50">
          <span className="truncate">{context.filter(Boolean).join(' · ')}</span>
          <span>—</span>
          <button onClick={openNote} className="shrink-0 text-white/60 underline-offset-2 hover:text-white hover:underline">
            {t('alarm.openNote')}
          </button>
        </p>
        <div className="flex flex-wrap justify-center gap-1.5 pt-1">
          {choices.map((choice) => (
            <button
              key={choice}
              onClick={() => setSnooze(choice)}
              aria-pressed={snooze === choice}
              className={`rounded-full border px-3 py-1 text-xs ${
                snooze === choice ? 'border-accent bg-accent/20 text-accent' : 'border-transparent bg-white/10 text-white/80 hover:bg-white/15'
              }`}
            >
              {snoozeLabel(choice)}
            </button>
          ))}
        </div>
        <div className="grid w-full grid-cols-2 gap-2.5 pt-1">
          <button onClick={snoozeNow} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold hover:bg-white/15">
            <IconClock className="size-4 shrink-0" />
            {t('alarm.snoozeFor', { duration: snoozeLabel(snooze) })}
            <kbd className="rounded border border-white/25 px-1 text-[10px] font-normal text-white/55">Esc</kbd>
          </button>
          <button
            onClick={done}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-neutral-950 hover:bg-accent-strong"
          >
            <IconCheck className="size-4 shrink-0" />
            {t('alarm.done')}
            <kbd className="rounded border border-neutral-950/30 px-1 text-[10px] font-normal text-neutral-950/60">↵</kbd>
          </button>
        </div>
        <p className="flex items-center gap-1.5 pt-0.5 text-[11px] text-white/40">
          <IconVolume className="size-3.5 shrink-0" />
          {t('alarm.footer', { sound: t(`alarm.sound.${sound}`) })}
        </p>
      </div>
    </div>
  )
}
