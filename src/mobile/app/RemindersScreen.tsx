import { useMemo, useRef, useState } from 'react'
import type { Note, Reminder } from '@shared/types'
import { getLocale, t } from '@shared/i18n'
import {
  armed,
  countInLists,
  describeReminder,
  formatReminder,
  formatReminderWhen,
  groupedList,
  isDone,
  isOverdue,
  parseReminderPhrase,
  snoozeOptions,
  startOfDay,
  type ReminderEntry,
  type ReminderList
} from '@shared/reminders'
import { useNotesStore } from '@renderer/state/useNotesStore'
import { useNow } from '@renderer/state/useNow'
import { useUndoableComplete } from '@renderer/state/useUndoableComplete'
import { IconAlarm, IconArrowLeft, IconCheck, IconClock, IconPlus, IconRepeat } from '@renderer/icons'
import { BottomSheet, SheetRow } from './BottomSheet'

/** Horizontal travel past which a released swipe triggers its action. */
const SWIPE_TRIGGER_PX = 80
const SWIPE_MAX_PX = 120

/** « Reporter à… »: the snooze choices of a reminder, each with the time it lands on. */
export function SnoozeSheet({ entry, onClose }: { entry: ReminderEntry; onClose: () => void }): React.JSX.Element {
  const now = Date.now()
  return (
    <BottomSheet label={t('reminder.snoozeTo')} onClose={onClose}>
      <div className="px-2 pb-2">
        <p className="text-lg font-bold">{t('reminder.snoozeTo')}</p>
        <p className="truncate text-[13px] text-m-muted">{entry.text || t('note.untitled')}</p>
      </div>
      {snoozeOptions(now).map((option) => (
        <SheetRow
          key={option.key}
          icon={<IconClock />}
          label={t(`reminder.snooze.${option.key}`)}
          value={formatReminderWhen(option.at, false, now, false)}
          onPress={() => {
            window.aeronotes.snoozeReminder(entry.noteId, option.at, entry.lineId)
            onClose()
          }}
        />
      ))}
    </BottomSheet>
  )
}

interface RowProps {
  entry: ReminderEntry
  now: number
  onOpen: () => void
  onSnooze: () => void
}

/**
 * A reminder line (Figma « reminder/row », 64 dp). Circle = done (3 s to
 * undo), tap = the note; swipe right = done, swipe left = snooze choices.
 */
function ReminderRow({ entry, now, onOpen, onSnooze }: RowProps): React.JSX.Element {
  const folders = useNotesStore((s) => s.folders)
  const { checked, pending, toggle } = useUndoableComplete(entry)
  const { note } = entry
  const [dx, setDx] = useState(0)
  const gesture = useRef<{ x: number; y: number; horizontal: boolean | null; moved: boolean } | null>(null)
  const done = isDone(entry.reminder)
  const late = isOverdue(entry.reminder, now)

  const release = (): void => {
    if (dx >= SWIPE_TRIGGER_PX && !checked) toggle()
    else if (dx <= -SWIPE_TRIGGER_PX && !done) onSnooze()
    setDx(0)
  }

  return (
    <div className="relative overflow-hidden">
      {/* What the swipe reveals, under the opaque row: done on the left, snooze on the right. */}
      <div className={`absolute inset-0 flex items-center justify-between px-6 text-m-bg ${dx > 0 ? 'bg-emerald-300' : 'bg-accent'}`}>
        <span className="flex flex-col items-center text-xs font-medium">
          <IconCheck width={20} height={20} />
          {t('reminder.done')}
        </span>
        <span className="flex flex-col items-center text-xs font-medium">
          <IconClock width={20} height={20} />
          {t('reminder.snooze')}
        </span>
      </div>
      <div
        onPointerDown={(e) => {
          gesture.current = { x: e.clientX, y: e.clientY, horizontal: null, moved: false }
        }}
        onPointerMove={(e) => {
          const g = gesture.current
          if (!g) return
          const ddx = e.clientX - g.x
          const ddy = e.clientY - g.y
          if (g.horizontal === null && Math.hypot(ddx, ddy) > 8) {
            g.horizontal = Math.abs(ddx) > Math.abs(ddy)
            if (g.horizontal) e.currentTarget.setPointerCapture(e.pointerId)
          }
          if (g.horizontal) {
            g.moved = true
            setDx(Math.max(-SWIPE_MAX_PX, Math.min(SWIPE_MAX_PX, ddx)))
          }
        }}
        onPointerUp={() => {
          if (gesture.current?.horizontal) release()
        }}
        onPointerCancel={() => {
          gesture.current = null
          setDx(0)
        }}
        onClickCapture={(e) => {
          // The click that ends a swipe is not a tap.
          if (gesture.current?.moved) {
            e.stopPropagation()
            e.preventDefault()
          }
          gesture.current = null
        }}
        onClick={onOpen}
        className={`relative flex min-h-16 items-center gap-3.5 bg-m-surface px-4 py-3 ${dx === 0 ? 'transition-transform duration-200' : ''}`}
        style={{ transform: `translateX(${dx}px)`, touchAction: 'pan-y' }}
      >
        <button
          type="button"
          aria-pressed={checked}
          aria-label={checked ? t('reminder.markUndone') : t('reminder.markDone')}
          onClick={(e) => {
            e.stopPropagation()
            toggle()
          }}
          // 48 dp target around the 22 dp circle.
          className="-m-3 flex h-12 w-12 shrink-0 items-center justify-center"
        >
          <span
            className={`flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 ${
              checked ? 'border-accent bg-accent text-m-bg' : 'border-m-muted'
            }`}
          >
            {checked && <IconCheck width={14} height={14} />}
          </span>
        </button>
        {/* Ticked, waiting for the undo delay: the content fades, the row stays opaque. */}
        <span className={`min-w-0 flex-1 ${pending ? 'opacity-60' : ''}`}>
          <span className={`block truncate text-base font-medium ${checked ? 'text-m-muted line-through' : ''}`}>
            {entry.text || t('note.untitled')}
          </span>
          {/* A line's reminder says which note it lives in; a note's own, which folder. */}
          <span className="block truncate text-[13px] text-m-muted">
            {entry.lineId ? note.title || t('note.untitled') : folders.find((f) => f.id === note.folderId)?.name}
          </span>
        </span>
        <span
          className={`flex shrink-0 items-center gap-1 rounded-full py-[3px] pr-2 pl-1.5 text-xs font-medium ${pending ? 'opacity-60' : ''} ${
            done ? 'bg-m-raised text-m-muted' : late ? 'bg-m-danger/20 text-m-danger' : 'bg-accent/20 text-accent'
          }`}
        >
          {late ? <IconAlarm width={14} height={14} /> : <IconClock width={14} height={14} />}
          {formatReminder(done ? { at: entry.reminder.doneAt ?? entry.reminder.at } : entry.reminder, now)}
          {entry.reminder.repeat && !done && <IconRepeat width={14} height={14} />}
        </span>
      </div>
    </div>
  )
}

interface RemindersScreenProps {
  list: ReminderList
  onClose: () => void
  onOpenNote: (note: Note) => void
}

/**
 * A smart list full screen (Figma « Rappels », A3), over the pages like the
 * trash: quick add on top (a sentence; its date is understood), sections from
 * `groupedList`, rows that open their note.
 */
export function RemindersScreen({ list, onClose, onOpenNote }: RemindersScreenProps): React.JSX.Element {
  const notes = useNotesStore((s) => s.notes)
  const folders = useNotesStore((s) => s.folders)
  const currentFolderId = useNotesStore((s) => s.currentFolderId)
  const now = useNow()
  const [text, setText] = useState('')
  const [snoozeFor, setSnoozeFor] = useState<ReminderEntry | null>(null)

  const groups = useMemo(() => groupedList(list, notes, now), [list, notes, now])
  const counts = useMemo(() => countInLists(notes, now), [notes, now])
  const folder = folders.find((f) => f.id === currentFolderId) ?? folders[0]

  const parsed = text.trim() ? parseReminderPhrase(text.trim(), now) : undefined
  // No date in the sentence: it is for today, all day.
  const quickReminder: Reminder | undefined = parsed && (parsed.reminder ?? { at: startOfDay(now), allDay: true })
  const quickAdd = (): void => {
    if (!parsed || !quickReminder || !folder) return
    void window.aeronotes.addNote(folder.id, { title: parsed.title, reminder: armed(quickReminder, Date.now()) })
    setText('')
  }

  const subtitle =
    list === 'today'
      ? [
          new Date(now).toLocaleDateString(getLocale(), { weekday: 'long', day: 'numeric', month: 'long' }),
          t(counts.today === 1 ? 'reminders.count.one' : 'reminders.count.many', { count: counts.today }),
          ...(counts.overdue > 0 ? [t('reminders.overdueCount', { count: counts.overdue })] : [])
        ].join(' · ')
      : t(groups.reduce((n, g) => n + g.entries.length, 0) === 1 ? 'reminders.count.one' : 'reminders.count.many', {
          count: groups.reduce((n, g) => n + g.entries.length, 0)
        })

  return (
    // Above the bottom bar (z-10), below an opened note (z-20): back from the note returns here.
    <div className="safe-top fixed inset-0 z-[15] flex flex-col bg-m-bg">
      <div className="px-4 pt-2">
        <button type="button" aria-label={t('mobile.back')} className="glass-button" onClick={onClose}>
          <IconArrowLeft />
        </button>
        <h1 className="mt-4 text-[28px] font-extrabold">{t(`reminders.list.${list}`)}</h1>
        <p className="text-[13px] text-m-muted first-letter:uppercase">{subtitle}</p>
      </div>

      {(list === 'today' || list === 'scheduled') && folder && (
        <div className="px-4 pt-4">
          <label className="flex h-[52px] items-center gap-3 rounded-2xl bg-m-surface px-3.5">
            <IconPlus width={22} height={22} className="shrink-0 text-accent" />
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && quickAdd()}
              enterKeyHint="done"
              placeholder={t('reminders.quickAdd')}
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-m-muted"
            />
          </label>
          {parsed && quickReminder && (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-m-muted">
              <span className="rounded-full bg-accent/20 px-2 py-0.5 font-medium text-accent">{describeReminder(quickReminder, now)}</span>
              <span>{t('reminders.quickAddHint', { folder: folder.name })}</span>
            </p>
          )}
        </div>
      )}

      <div className="safe-bottom no-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pt-5 pb-6">
        {groups.map((group) => (
          <section key={group.key} className="flex flex-col gap-2 pb-2">
            {group.label && (
              <h2 className={`px-1 text-[13px] font-medium ${group.late ? 'text-m-danger' : 'text-m-muted'}`}>{group.label}</h2>
            )}
            <div className="divide-y divide-m-border overflow-hidden rounded-[20px] bg-m-surface">
              {group.entries.map((entry) => (
                <ReminderRow
                  key={entry.key}
                  entry={entry}
                  now={now}
                  onOpen={() => onOpenNote(entry.note)}
                  onSnooze={() => setSnoozeFor(entry)}
                />
              ))}
            </div>
          </section>
        ))}
        {groups.length === 0 && <p className="pt-16 text-center text-sm text-m-muted">{t(`reminders.empty.${list}`)}</p>}
      </div>

      {snoozeFor && <SnoozeSheet entry={snoozeFor} onClose={() => setSnoozeFor(null)} />}
    </div>
  )
}
