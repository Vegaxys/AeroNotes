import { useEffect, useRef, useState } from 'react'
import type { Note, Reminder } from '@shared/types'
import { getLocale, t } from '@shared/i18n'
import { LEAD_MINUTES_CHOICES, armed, describeReminder, formatReminderWhen, reminderPresets } from '@shared/reminders'
import { useNotesStore } from '@renderer/state/useNotesStore'
import {
  REPEAT_CHOICES,
  WEEK_ORDER,
  draftOf,
  intervalUnit,
  reminderOf,
  repeatLabel,
  withPresetDate,
  type ReminderDraft
} from './reminderDraft'

const inputClass =
  'rounded border border-white/15 bg-neutral-800 px-1.5 py-1 text-[11px] text-white outline-none focus:border-white/40'
const darkPickers = { colorScheme: 'dark' } as const

function Row({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <label className="flex items-center justify-between gap-2 px-2 py-1">
      <span className="text-white/70">{label}</span>
      <span className="flex items-center gap-1">{children}</span>
    </label>
  )
}

interface ReminderPanelProps {
  note: Note
  onClose: () => void
}

/**
 * The desktop reminder editor (Figma « Rappels », D3), shown from the note's
 * ⏰ button / Ctrl+R and from the right-click menu. Same content and order as
 * the phone's sheet: one-click presets (they save and close), then date,
 * repeat and lead, a sentence that reads the result back, Save.
 * Keyboard: 1–4 pick a preset, Enter saves, Escape closes.
 */
export function ReminderPanel({ note, onClose }: ReminderPanelProps): React.JSX.Element {
  const setNoteReminder = useNotesStore((s) => s.setNoteReminder)
  const [now] = useState(() => Date.now())
  const [draft, setDraft] = useState(() => draftOf(note.reminder, now))
  const patch = (changes: Partial<ReminderDraft>): void => setDraft((current) => ({ ...current, ...changes }))
  const presets = reminderPresets(now)
  const rootRef = useRef<HTMLDivElement>(null)

  // Take the keyboard from the note body: 1–4 and Enter are the panel's now.
  useEffect(() => rootRef.current?.focus(), [])

  const save = (reminder: Reminder): void => {
    setNoteReminder(note.id, armed(reminder, Date.now()))
    onClose()
  }
  const applyPreset = (at: number): void => save(withPresetDate(draft, at))

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement
      const typing = target.tagName === 'INPUT' || target.tagName === 'SELECT'
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'Enter' && target.tagName !== 'BUTTON') {
        event.preventDefault()
        save(reminderOf(draft))
      } else if (!typing && /^[1-4]$/.test(event.key)) {
        event.preventDefault()
        applyPreset(presets[Number(event.key) - 1].at)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  const preview = reminderOf(draft)

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="flex w-72 max-w-full flex-col gap-0.5 text-xs text-white/85 outline-none"
      onClick={(e) => e.stopPropagation()}
    >
      <p className="px-2 pt-1 pb-1.5 text-[13px] font-semibold text-white">⏰ {t('reminder.menu')}</p>
      {presets.map((preset, index) => (
        <button
          key={preset.key}
          onClick={() => applyPreset(preset.at)}
          className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-white/10"
        >
          <span className="flex-1">{t(`reminder.preset.${preset.key}`)}</span>
          <span className="text-white/50">{formatReminderWhen(preset.at, false, now, false)}</span>
          <kbd className="rounded border border-white/20 px-1 text-[10px] text-white/50">{index + 1}</kbd>
        </button>
      ))}
      <div className="my-1 h-px bg-white/10" />

      <Row label={t('reminder.date')}>
        <input type="date" value={draft.day} onChange={(e) => e.target.value && patch({ day: e.target.value })} className={inputClass} style={darkPickers} />
        {!draft.allDay && (
          <input type="time" value={draft.time} onChange={(e) => e.target.value && patch({ time: e.target.value })} className={inputClass} style={darkPickers} />
        )}
      </Row>
      <Row label={t('reminder.allDay')}>
        <span className="text-[10px] text-white/40">{draft.allDay ? t('reminder.allDayHint') : ''}</span>
        <input type="checkbox" checked={draft.allDay} onChange={(e) => patch({ allDay: e.target.checked })} className="accent-[var(--color-accent)]" />
      </Row>
      <Row label={t('reminder.repeat')}>
        <select
          value={draft.repeat}
          onChange={(e) => patch({ repeat: e.target.value as ReminderDraft['repeat'] })}
          className={inputClass}
          style={darkPickers}
        >
          {REPEAT_CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {repeatLabel(choice)}
            </option>
          ))}
        </select>
      </Row>
      {draft.repeat === 'weekly' && (
        <div className="flex justify-end gap-1 px-2 py-1">
          {WEEK_ORDER.map((day) => {
            const on = draft.weekdays.includes(day)
            const label = new Date(2024, 0, 7 + day).toLocaleDateString(getLocale(), { weekday: 'narrow' })
            return (
              <button
                key={day}
                onClick={() =>
                  // Never zero days: the last one stays.
                  patch({ weekdays: on ? (draft.weekdays.length > 1 ? draft.weekdays.filter((d) => d !== day) : draft.weekdays) : [...draft.weekdays, day] })
                }
                aria-pressed={on}
                className={`h-6 w-6 rounded-full text-[10px] font-semibold ${on ? 'bg-accent text-neutral-950' : 'bg-white/10 text-white/70 hover:bg-white/15'}`}
              >
                {label}
              </button>
            )
          })}
        </div>
      )}
      {draft.repeat !== 'never' && draft.repeat !== 'workdays' && (
        <Row label={t('repeat.interval')}>
          <input
            type="number"
            min={1}
            max={99}
            value={draft.interval}
            onChange={(e) => patch({ interval: Number(e.target.value) })}
            className={`${inputClass} w-12`}
          />
          <span className="text-white/60">
            {t(`repeat.unit.${intervalUnit(draft.repeat)}`)}
          </span>
        </Row>
      )}
      {draft.repeat !== 'never' && (
        <Row label={t('reminder.ends')}>
          <input type="date" value={draft.until} onChange={(e) => patch({ until: e.target.value })} className={inputClass} style={darkPickers} />
        </Row>
      )}
      <Row label={t('reminder.lead')}>
        <select value={draft.lead} onChange={(e) => patch({ lead: Number(e.target.value) })} className={inputClass} style={darkPickers}>
          {LEAD_MINUTES_CHOICES.map((minutes) => (
            <option key={minutes} value={minutes}>
              {t(`reminder.lead.${minutes as 0 | 5 | 15 | 60 | 1440}`)}
            </option>
          ))}
        </select>
      </Row>

      <p className="px-2 pt-1.5 pb-1 text-[11px] text-accent">{describeReminder(preview, now)}</p>
      <div className="mt-1 flex items-center justify-between border-t border-white/10 px-1 pt-1.5">
        {note.reminder ? (
          <button
            onClick={() => {
              setNoteReminder(note.id, undefined)
              onClose()
            }}
            className="rounded px-1.5 py-1 text-red-400 hover:bg-white/10"
          >
            {t('reminder.remove')}
          </button>
        ) : (
          <span />
        )}
        <button onClick={() => save(preview)} className="rounded-md bg-accent px-3 py-1.5 font-semibold text-neutral-950 hover:bg-accent-strong">
          {t('reminder.save')} ↵
        </button>
      </div>
    </div>
  )
}
