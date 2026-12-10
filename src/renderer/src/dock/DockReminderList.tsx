import { useEffect, useMemo, useState } from 'react'
import type { Reminder } from '@shared/types'
import { t } from '@shared/i18n'
import {
  REMINDER_LISTS,
  armed,
  countInLists,
  describeReminder,
  describeRepeat,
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
import { IconAlarm, IconCheck, IconCheckSquare, IconClock, IconRepeat } from '@renderer/icons'

/** Dot color of each smart list (same hues as the phone's tiles). */
const LIST_COLORS: Record<ReminderList, string> = {
  today: 'bg-accent',
  scheduled: 'bg-orange-300',
  overdue: 'bg-red-400',
  done: 'bg-emerald-300'
}

/**
 * The four smart lists on top of the dock's folder list (Figma « Rappels »,
 * D1): count first, so what is pending reads without opening anything.
 * « Aujourd'hui » is outlined while something in it is late.
 */
export function DockReminderTiles(): React.JSX.Element {
  const notes = useNotesStore((s) => s.notes)
  const setReminderList = useNotesStore((s) => s.setReminderList)
  const now = useNow()
  const counts = useMemo(() => countInLists(notes, now), [notes, now])

  return (
    <div className="grid grid-cols-2 gap-2">
      {REMINDER_LISTS.map((list) => (
        <button
          key={list}
          onClick={() => setReminderList(list)}
          className={`flex flex-col gap-1 rounded-[var(--radius-md)] border bg-neutral-900/80 px-3 py-2.5 text-left text-white transition-colors hover:bg-neutral-800/80 ${
            list === 'today' && counts.overdue > 0 ? 'border-[var(--color-accent)]' : 'border-white/10'
          }`}
        >
          <span className="flex items-center justify-between">
            <span className={`h-2.5 w-2.5 rounded-full ${LIST_COLORS[list]}`} aria-hidden />
            <span className="text-lg leading-none font-semibold">{counts[list]}</span>
          </span>
          <span className="text-xs font-medium text-white/60">{t(`reminders.list.${list}`)}</span>
        </button>
      ))}
    </div>
  )
}

function SnoozeMenu({ entry, onClose }: { entry: ReminderEntry; onClose: () => void }): React.JSX.Element {
  const snoozeReminder = useNotesStore((s) => s.snoozeReminder)
  const now = Date.now()
  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest('.snooze-menu')) return
      onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [onClose])
  return (
    <div
      data-mouse-live=""
      onClick={(e) => e.stopPropagation()}
      className="snooze-menu absolute top-full right-0 z-30 mt-1 w-48 rounded-[var(--radius-sm)] border border-white/15 bg-neutral-900/95 p-1 text-xs text-white/85 shadow-2xl"
    >
      {snoozeOptions(now).map((option) => (
        <button
          key={option.key}
          onClick={() => {
            snoozeReminder(entry.noteId, option.at, entry.lineId)
            onClose()
          }}
          className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-white/10"
        >
          <span>{t(`reminder.snooze.${option.key}`)}</span>
          <span className="text-white/45">{formatReminderWhen(option.at, false, now, false)}</span>
        </button>
      ))}
    </div>
  )
}

function ReminderRow({ entry, now }: { entry: ReminderEntry; now: number }): React.JSX.Element {
  const folders = useNotesStore((s) => s.folders)
  const detachNote = useNotesStore((s) => s.detachNote)
  const [snoozeOpen, setSnoozeOpen] = useState(false)
  const { checked, pending: pendingDone, toggle: toggleDone } = useUndoableComplete(entry)
  const { note, reminder } = entry
  const done = isDone(reminder)
  const late = isOverdue(reminder, now)
  // A line's reminder says which note it lives in; a note's own, which folder.
  const where = entry.lineId ? note.title || t('note.untitled') : folders.find((f) => f.id === note.folderId)?.name
  return (
    <div
      onClick={() => detachNote(note.id)}
      className={`group relative flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-white transition-opacity hover:bg-white/10 ${
        pendingDone ? 'opacity-50' : ''
      }`}
    >
      <button
        onClick={(event) => {
          event.stopPropagation()
          toggleDone()
        }}
        aria-pressed={checked}
        aria-label={checked ? t('reminder.markUndone') : t('reminder.markDone')}
        title={checked ? t('reminder.markUndone') : t('reminder.markDone')}
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px] text-[9px] leading-none ${
          checked ? 'border-accent bg-accent text-neutral-950' : 'border-white/50 hover:border-white'
        }`}
      >
        {checked && <IconCheck className="size-2.5" />}
      </button>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[13px] font-medium ${checked ? 'text-white/50 line-through' : 'text-white/90'}`}>
          {entry.text || t('note.untitled')}
        </span>
        <span className="flex items-center gap-1 truncate text-[11px] text-white/50">
          {entry.lineId && <IconCheckSquare className="size-3 shrink-0" />}
          <span className="truncate">{where}</span>
          {reminder.repeat && (
            <>
              <span>·</span>
              <IconRepeat className="size-3 shrink-0" />
              <span className="truncate">{describeRepeat(reminder.repeat, reminder.at)}</span>
            </>
          )}
        </span>
      </span>
      {!done && (
        <button
          onClick={(event) => {
            event.stopPropagation()
            setSnoozeOpen((open) => !open)
          }}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs text-white/0 group-hover:bg-white/10 group-hover:text-white/80 hover:!bg-white/20"
          aria-label={t('reminder.snoozeTo')}
          title={t('reminder.snoozeTo')}
        >
          <IconClock className="size-3.5" />
        </button>
      )}
      <span
        className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
          done ? 'bg-white/10 text-white/50' : late ? 'bg-red-400/20 text-red-300' : 'bg-accent/20 text-accent'
        }`}
      >
        {reminder.alarm && !done && <IconAlarm className="size-3 shrink-0" />}
        {formatReminder(done ? { at: reminder.doneAt ?? reminder.at } : reminder, now)}
      </span>
      {snoozeOpen && <SnoozeMenu entry={entry} onClose={() => setSnoozeOpen(false)} />}
    </div>
  )
}

/** Quick add: a sentence becomes a note holding a reminder, in the first folder. */
function QuickAdd({ list }: { list: ReminderList }): React.JSX.Element | null {
  const folders = useNotesStore((s) => s.folders)
  const addReminderNote = useNotesStore((s) => s.addReminderNote)
  const [text, setText] = useState('')
  const folder = useMemo(() => [...folders].sort((a, b) => a.createdAt - b.createdAt)[0], [folders])
  if (!folder || list === 'done' || list === 'overdue') return null

  const now = Date.now()
  const parsed = text.trim() ? parseReminderPhrase(text.trim(), now) : undefined
  // No date in the sentence: it is for today, all day.
  const reminder: Reminder | undefined = parsed && (parsed.reminder ?? { at: startOfDay(now), allDay: true })

  return (
    <div className="space-y-1.5">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || !parsed || !reminder) return
          addReminderNote(folder.id, parsed.title, armed(reminder, Date.now()))
          setText('')
        }}
        placeholder={t('reminders.quickAdd')}
        spellCheck={false}
        className="h-10 w-full rounded-[var(--radius-sm)] border border-white/15 bg-neutral-900/95 px-3 text-sm text-white outline-none placeholder:text-white/40 focus:border-[var(--color-accent)]"
      />
      {parsed && reminder && (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-1 text-[11px] text-white/55">
          <span className="rounded-full bg-accent/20 px-2 py-0.5 font-medium text-accent">{describeReminder(reminder, now)}</span>
          <span>{t('reminders.quickAddHint', { folder: folder.name })}</span>
        </p>
      )}
    </div>
  )
}

/**
 * A smart list opened in the dock (Figma « Rappels », D2): sections from
 * `groupedList`, a circle to complete (undoable for 3 s), hover snooze, and a
 * click on a row opens the note as a post-it.
 */
export function DockReminderList(): React.JSX.Element {
  const list = useNotesStore((s) => s.reminderList) ?? 'today'
  const notes = useNotesStore((s) => s.notes)
  const searchQuery = useNotesStore((s) => s.searchQuery)
  const now = useNow()

  const groups = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    const groups = groupedList(list, notes, now)
    if (!query) return groups
    // A line matches on its own text or its note's title; a note on its title and text.
    const matches = (entry: ReminderEntry): boolean =>
      `${entry.text} ${entry.note.title} ${entry.lineId ? '' : entry.note.contentPreview}`.toLowerCase().includes(query)
    return groups.map((group) => ({ ...group, entries: group.entries.filter(matches) })).filter((group) => group.entries.length > 0)
  }, [list, notes, searchQuery, now])

  return (
    <div className="dock-scroll dock-scroll-list flex-1 space-y-3 overflow-y-auto p-3">
      <QuickAdd list={list} />
      {groups.map((group) => (
        <section key={group.key} className="space-y-1">
          {group.label && (
            <h3 className={`px-1 text-[10px] font-semibold tracking-wide uppercase ${group.late ? 'text-red-400' : 'text-white/50'}`}>
              {group.label}
            </h3>
          )}
          <div className="rounded-[var(--radius-md)] border border-white/10 bg-neutral-900/80 p-1">
            {group.entries.map((entry) => (
              <ReminderRow key={entry.key} entry={entry} now={now} />
            ))}
          </div>
        </section>
      ))}
      {groups.length === 0 && <p className="mt-4 text-center text-xs text-white/40">{t(`reminders.empty.${list}`)}</p>}
    </div>
  )
}
