import { useEffect, useRef, useState } from 'react'
import type { Reminder } from '@shared/types'
import { getLocale, t } from '@shared/i18n'
import {
  LEAD_MINUTES_CHOICES,
  armed,
  describeReminder,
  describeRepeat,
  formatReminder,
  formatReminderWhen,
  parseReminderPhrase,
  reminderPresets
} from '@shared/reminders'
import {
  REPEAT_CHOICES,
  WEEK_ORDER,
  draftOf,
  intervalUnit,
  reminderOf,
  repeatLabel,
  withPhrase,
  withPresetDate,
  type ReminderDraft
} from './reminderDraft'
import {
  IconAlarm,
  IconArrowLeft,
  IconBell,
  IconCalendar,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconPencil,
  IconRepeat,
  IconSun
} from '@renderer/icons'

type View = 'main' | 'date' | 'repeat' | 'lead'

const ICON = 'size-4 shrink-0'
const ROW = 'flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left hover:bg-white/10'
const FIELD =
  'h-7 rounded-md border border-white/15 bg-white/5 px-2 text-xs text-white outline-none focus:border-accent'
const darkPickers = { colorScheme: 'dark' } as const
const leadLabel = (minutes: number): string => t(`reminder.lead.${minutes as 0 | 5 | 15 | 60 | 1440}`)

/** On/off switch (Figma « toggle », desktop size). */
function Switch({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors ${on ? 'justify-end bg-accent' : 'justify-start bg-white/15'}`}
    >
      <span className={`size-4 rounded-full ${on ? 'bg-neutral-950' : 'bg-white/60'}`} />
    </button>
  )
}

/** A line of a sub-panel's list, ticked when chosen. */
function Choice({ on, label, onPick }: { on: boolean; label: string; onPick: () => void }): React.JSX.Element {
  return (
    <button onClick={onPick} className={ROW} aria-pressed={on}>
      <span className="flex-1">{label}</span>
      {on && <IconCheck className={`${ICON} text-accent`} />}
    </button>
  )
}

function SubHeader({ title, onBack }: { title: string; onBack: () => void }): React.JSX.Element {
  return (
    <button onClick={onBack} className={`${ROW} font-semibold text-white`}>
      <IconArrowLeft className={ICON} />
      {title}
    </button>
  )
}

interface ReminderPanelProps {
  /** What the reminder is about (the note's title or the line's text), for screen readers. */
  subject: string
  reminder?: Reminder
  /** The reminder to keep (already armed), or undefined to remove it. The panel closes itself after. */
  onSave: (reminder: Reminder | undefined) => void
  onClose: () => void
}

/**
 * The desktop reminder editor (Figma « Rappels », D3) of a note or a
 * checklist line, shown from the note's bell / Ctrl+R, the right-click menu,
 * a dock chip or a line's chip. A menu, keyboard first: a sentence to type
 * (« demain 9h chaque lundi », read back live in the chip under it), one-click
 * presets (they save and close), then rows that open a sub-panel (date and
 * time, repeat, lead) and the alarm switch; Remove / Save at the bottom.
 * Keyboard: typing goes to the sentence, 1–4 pick a preset, Enter saves,
 * Escape leaves a sub-panel, then closes.
 */
export function ReminderPanel({ subject, reminder, onSave, onClose }: ReminderPanelProps): React.JSX.Element {
  const [now] = useState(() => Date.now())
  const [draft, setDraft] = useState(() => draftOf(reminder, now))
  const [phrase, setPhrase] = useState('')
  const [view, setView] = useState<View>('main')
  const patch = (changes: Partial<ReminderDraft>): void => setDraft((current) => ({ ...current, ...changes }))
  const presets = reminderPresets(now)
  const rootRef = useRef<HTMLDivElement>(null)
  const phraseRef = useRef<HTMLInputElement>(null)

  // Take the keyboard from the note body: 1–4 and Enter are the panel's now.
  useEffect(() => rootRef.current?.focus(), [])

  const save = (next: Reminder | undefined): void => {
    onSave(next && armed(next, Date.now()))
    onClose()
  }
  const applyPreset = (at: number): void => save(withPresetDate(draft, at))
  const parsed = phrase.trim() ? parseReminderPhrase(phrase.trim(), now).reminder : undefined
  const preview = reminderOf(draft)
  // The sentence fills the form as it is typed: every row then says the same thing.
  const typePhrase = (text: string): void => {
    setPhrase(text)
    const read = text.trim() ? parseReminderPhrase(text.trim(), now).reminder : undefined
    if (read) setDraft((current) => draftOf(withPhrase(current, read), now))
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement
      const typing = target.tagName === 'INPUT' || target.tagName === 'SELECT'
      if (event.key === 'Escape') {
        event.preventDefault()
        if (view === 'main') onClose()
        else setView('main')
      } else if (event.key === 'Enter' && target.tagName !== 'BUTTON') {
        event.preventDefault()
        // A sentence that holds no date saves nothing: the hint says why.
        if (!phrase.trim() || parsed) save(preview)
      } else if (view === 'main' && !typing && /^[1-4]$/.test(event.key)) {
        event.preventDefault()
        applyPreset(presets[Number(event.key) - 1].at)
      } else if (view === 'main' && !typing && event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
        // Any other character starts the sentence: the key lands in its field.
        phraseRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  const footer = (
    <div className="mt-1 flex items-center justify-between border-t border-white/10 px-1 pt-2 pb-0.5">
      {reminder ? (
        <button onClick={() => save(undefined)} className="rounded-md px-1.5 py-1 text-red-400 hover:bg-white/10">
          {t('reminder.remove')}
        </button>
      ) : (
        <span />
      )}
      <button
        onClick={() => save(preview)}
        className="flex h-7 items-center gap-1.5 rounded-md bg-accent px-3 font-semibold text-neutral-950 hover:bg-accent-strong"
      >
        {t('reminder.save')}
        <span aria-hidden className="font-normal opacity-70">↵</span>
      </button>
    </div>
  )

  let body: React.ReactNode
  if (view === 'date') {
    body = (
      <>
        <SubHeader title={t('reminder.dateTime')} onBack={() => setView('main')} />
        <div className="flex items-center gap-2 px-2 py-1.5">
          <IconCalendar className={`${ICON} text-white/60`} />
          <input
            type="date"
            value={draft.day}
            onChange={(e) => e.target.value && patch({ day: e.target.value })}
            aria-label={t('reminder.date')}
            className={`${FIELD} flex-1`}
            style={darkPickers}
          />
        </div>
        {!draft.allDay && (
          <div className="flex items-center gap-2 px-2 py-1.5">
            <IconClock className={`${ICON} text-white/60`} />
            <input
              type="time"
              value={draft.time}
              onChange={(e) => e.target.value && patch({ time: e.target.value })}
              aria-label={t('reminder.time')}
              className={`${FIELD} flex-1`}
              style={darkPickers}
            />
          </div>
        )}
        <div className={ROW}>
          <IconSun className={ICON} />
          <span className="flex-1">{t('reminder.allDay')}</span>
          {draft.allDay && <span className="text-white/45">{t('reminder.allDayHint')}</span>}
          <Switch on={draft.allDay} onChange={(allDay) => patch({ allDay })} label={t('reminder.allDay')} />
        </div>
      </>
    )
  } else if (view === 'repeat') {
    body = (
      <>
        <SubHeader title={t('reminder.repeat')} onBack={() => setView('main')} />
        {REPEAT_CHOICES.map((choice) => (
          <Choice key={choice} on={draft.repeat === choice} label={repeatLabel(choice)} onPick={() => patch({ repeat: choice })} />
        ))}
        {draft.repeat === 'weekly' && (
          <div className="flex justify-between gap-1 px-2 py-1.5">
            {WEEK_ORDER.map((day) => {
              const on = draft.weekdays.includes(day)
              return (
                <button
                  key={day}
                  onClick={() =>
                    // Never zero days: the last one stays.
                    patch({ weekdays: on ? (draft.weekdays.length > 1 ? draft.weekdays.filter((d) => d !== day) : draft.weekdays) : [...draft.weekdays, day] })
                  }
                  aria-pressed={on}
                  className={`size-7 rounded-full text-[11px] font-semibold ${on ? 'bg-accent text-neutral-950' : 'bg-white/10 text-white/70 hover:bg-white/15'}`}
                >
                  {new Date(2024, 0, 7 + day).toLocaleDateString(getLocale(), { weekday: 'narrow' })}
                </button>
              )
            })}
          </div>
        )}
        {draft.repeat !== 'never' && draft.repeat !== 'workdays' && (
          <div className="flex items-center gap-2 px-2 py-1.5">
            <span className="flex-1 text-white/70">{t('repeat.interval')}</span>
            <span className="flex h-7 items-center rounded-md bg-white/10">
              <button onClick={() => patch({ interval: Math.max(1, draft.interval - 1) })} className="h-7 w-7 text-white/70 hover:text-white" aria-label="−">
                −
              </button>
              <span className="w-5 text-center font-semibold">{draft.interval}</span>
              <button onClick={() => patch({ interval: Math.min(99, draft.interval + 1) })} className="h-7 w-7 text-white/70 hover:text-white" aria-label="+">
                +
              </button>
            </span>
            <span className="w-16 text-white/70">{t(`repeat.unit.${intervalUnit(draft.repeat)}`)}</span>
          </div>
        )}
        {draft.repeat !== 'never' && (
          <div className="flex items-center gap-2 px-2 py-1.5">
            <span className="flex-1 text-white/70">{t('reminder.ends')}</span>
            <input
              type="date"
              value={draft.until}
              min={draft.day}
              onChange={(e) => patch({ until: e.target.value })}
              aria-label={t('reminder.ends')}
              className={FIELD}
              style={darkPickers}
            />
          </div>
        )}
      </>
    )
  } else if (view === 'lead') {
    body = (
      <>
        <SubHeader title={t('reminder.lead')} onBack={() => setView('main')} />
        {LEAD_MINUTES_CHOICES.map((minutes) => (
          <Choice
            key={minutes}
            on={draft.lead === minutes}
            label={leadLabel(minutes)}
            onPick={() => {
              patch({ lead: minutes })
              setView('main')
            }}
          />
        ))}
      </>
    )
  } else {
    body = (
      <>
        <label className="flex h-9 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-2.5 focus-within:border-accent">
          <IconPencil className={`${ICON} text-white/50`} />
          <input
            ref={phraseRef}
            value={phrase}
            onChange={(e) => typePhrase(e.target.value)}
            placeholder={t('reminder.phrase')}
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-white/35"
          />
        </label>
        {/* The reminder as it stands, read back: what Enter will save. */}
        <div className="flex min-h-7 items-center gap-2 px-1 pt-1" title={describeReminder(preview, now)}>
          {phrase.trim() && !parsed ? (
            <span className="text-white/45">{t('reminder.phraseNone')}</span>
          ) : (
            <>
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-accent/20 px-2 py-0.5 font-medium text-accent">
                <IconClock className="size-3.5" />
                {formatReminder(preview, now)}
                {preview.repeat && <IconRepeat className="size-3.5" />}
              </span>
              <span className="truncate text-white/45">
                {preview.repeat ? describeRepeat(preview.repeat, preview.at) : ''}
                {phrase.trim() && ' · ↵'}
              </span>
            </>
          )}
        </div>
        <div className="my-1 h-px bg-white/10" />
        {presets.map((preset, index) => (
          <button key={preset.key} onClick={() => applyPreset(preset.at)} className={ROW}>
            {preset.key === 'later' ? <IconClock className={ICON} /> : <IconCalendar className={ICON} />}
            <span className="flex-1">{t(`reminder.preset.${preset.key}`)}</span>
            <span className="text-white/45">{formatReminderWhen(preset.at, false, now, false)}</span>
            <kbd className="rounded border border-white/20 px-1 text-[10px] text-white/50">{index + 1}</kbd>
          </button>
        ))}
        <button onClick={() => setView('date')} className={ROW}>
          <IconCalendar className={ICON} />
          <span className="flex-1">{t('reminder.dateTime')}…</span>
          <IconChevronRight className={`${ICON} text-white/40`} />
        </button>
        <div className="my-1 h-px bg-white/10" />
        <button onClick={() => setView('repeat')} className={ROW}>
          <IconRepeat className={ICON} />
          <span className="flex-1">{t('reminder.repeat')}</span>
          <span className="truncate text-white/45">{preview.repeat ? describeRepeat(preview.repeat, preview.at) : repeatLabel('never')}</span>
          <IconChevronRight className={`${ICON} text-white/40`} />
        </button>
        <button onClick={() => setView('lead')} className={ROW}>
          <IconBell className={ICON} />
          <span className="flex-1">{t('reminder.lead')}</span>
          <span className="text-white/45">{leadLabel(draft.lead)}</span>
          <IconChevronRight className={`${ICON} text-white/40`} />
        </button>
        <div className={ROW}>
          <IconAlarm className={ICON} />
          <span className="flex-1">
            {t('reminder.alarm')} <span className="text-white/45">({t('reminder.alarmHint').toLocaleLowerCase(getLocale())})</span>
          </span>
          <Switch on={draft.alarm} onChange={(alarm) => patch({ alarm })} label={t('reminder.alarm')} />
        </div>
      </>
    )
  }

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      aria-label={`${t('reminder.menu')} · ${subject || t('note.untitled')}`}
      className="flex w-80 max-w-full flex-col gap-0.5 p-1 text-[13px] text-white/90 outline-none"
      onClick={(e) => e.stopPropagation()}
    >
      {body}
      {footer}
    </div>
  )
}
