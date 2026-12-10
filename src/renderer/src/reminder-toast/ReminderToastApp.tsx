import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Note } from '@shared/types'
import { noteColorToCss } from '@shared/colorPalette'
import { t } from '@shared/i18n'
import { findEntry, formatReminder, formatReminderWhen, isDone, refOfKey, snoozeOptions, type ReminderEntry } from '@shared/reminders'
import { IconBell, IconCaretDown, IconClose } from '@renderer/icons'

const SNOOZE_MS = 10 * 60_000

/** A reminder the toast still has to show: notified, and neither done, snoozed nor edited since. */
function isShowable(entry: ReminderEntry | undefined): entry is ReminderEntry {
  return Boolean(entry && !isDone(entry.reminder) && entry.reminder.notifiedAt !== undefined)
}

function ToastCard({
  entry,
  menuOpen,
  onToggleMenu,
  onCloseMenu
}: {
  entry: ReminderEntry
  menuOpen: boolean
  onToggleMenu: () => void
  onCloseMenu: () => void
}): React.JSX.Element {
  const now = Date.now()
  const { note, lineId } = entry
  const snoozeTo = (until: number): void => {
    onCloseMenu()
    window.aeronotes.snoozeReminder(note.id, until, lineId)
  }
  // A line's reminder: the line is the title, the note says where it lives.
  const title = entry.text || t('note.untitled')
  const body = lineId ? note.title || t('note.untitled') : note.contentPreview

  return (
    <div className="flex w-[360px] flex-col items-end gap-1.5">
      {menuOpen && (
        // Above the card, in the flow: the window grows upward to fit it.
        <div className="w-48 rounded-[10px] border border-white/15 bg-neutral-900/95 p-1 text-xs text-white/85 shadow-2xl">
          {snoozeOptions(now)
            .filter((option) => option.key !== 'in10min')
            .map((option) => (
              <button
                key={option.key}
                onClick={() => snoozeTo(option.at)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-white/10"
              >
                <span>{t(`reminder.snooze.${option.key}`)}</span>
                <span className="text-white/45">{formatReminderWhen(option.at, false, now, false)}</span>
              </button>
            ))}
        </div>
      )}
      <div className="flex w-full overflow-hidden rounded-xl border border-white/12 bg-neutral-900/95 text-white shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
        {/* The note's own color: the reminder is recognized before it is read. */}
        <div className="w-[5px] shrink-0" style={{ background: noteColorToCss(note.color) }} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-white/55">
            <IconBell className="size-3.5 shrink-0" />
            <span className="flex-1 truncate">AeroNotes · {formatReminder(entry.reminder, now)}</span>
            <button
              onClick={() => window.aeronotes.dismissReminderToast(entry.key)}
              className="flex h-5 w-5 items-center justify-center rounded text-white/50 hover:bg-white/10 hover:text-white"
              aria-label={t('reminder.dismiss')}
              title={t('reminder.dismiss')}
            >
              <IconClose className="size-3.5" />
            </button>
          </div>
          <p className="truncate text-sm font-semibold">{title}</p>
          {body && <p className="line-clamp-2 text-xs leading-[17px] text-white/65">{body}</p>}
          <div className="flex items-center gap-1.5 pt-1">
            <button
              onClick={() => window.aeronotes.completeReminder(note.id, lineId)}
              className="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-accent-strong"
            >
              {t('reminder.done')}
            </button>
            <div className="flex overflow-hidden rounded-md bg-white/10">
              <button onClick={() => snoozeTo(Date.now() + SNOOZE_MS)} className="px-3 py-1.5 text-xs font-semibold hover:bg-white/10">
                {t('reminder.snooze10')}
              </button>
              <button
                onClick={onToggleMenu}
                className={`border-l border-white/15 px-2 text-xs hover:bg-white/10 ${menuOpen ? 'bg-white/10' : ''}`}
                aria-label={t('reminder.snoozeTo')}
                title={t('reminder.snoozeTo')}
              >
                <IconCaretDown className="size-3.5" />
              </button>
            </div>
            <button
              onClick={() => {
                window.aeronotes.dismissReminderToast(entry.key)
                void window.aeronotes.detachNote(note.id)
              }}
              className="rounded-md px-3 py-1.5 text-xs font-semibold text-white/75 hover:bg-white/10"
            >
              {t('reminder.open')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Content of the reminder toast window: one card per notified reminder,
 * newest at the bottom. It reports the height it needs after every render so
 * the main process sizes (or hides, at 0) the window around it.
 */
export function ReminderToastApp(): React.JSX.Element {
  const [keys, setKeys] = useState<string[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const lastHeight = useRef(-1)

  useEffect(() => {
    void window.aeronotes.getAllNotes().then(setNotes)
    const offNotes = window.aeronotes.onNotesChanged(setNotes)
    const offItems = window.aeronotes.onReminderToastItems(setKeys)
    return () => {
      offNotes()
      offItems()
    }
  }, [])

  const visible = keys.map((key) => findEntry(notes, refOfKey(key))).filter(isShowable)

  useLayoutEffect(() => {
    const height = visible.length > 0 ? (rootRef.current?.offsetHeight ?? 0) : 0
    if (height === lastHeight.current) return
    lastHeight.current = height
    window.aeronotes.resizeReminderToast(height)
  })

  return (
    <div ref={rootRef} className="flex flex-col items-center gap-2 p-2.5 select-none">
      {visible.map((entry) => (
        <ToastCard
          key={entry.key}
          entry={entry}
          menuOpen={menuFor === entry.key}
          onToggleMenu={() => setMenuFor(menuFor === entry.key ? null : entry.key)}
          onCloseMenu={() => setMenuFor(null)}
        />
      ))}
    </div>
  )
}
