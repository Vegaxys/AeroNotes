import { useEffect, useState } from 'react'
import type { Note } from '@shared/types'
import { getLocale, t } from '@shared/i18n'
import { LEAD_MINUTES_CHOICES, armed, describeReminder, describeRepeat, formatReminderWhen, reminderPresets } from '@shared/reminders'
import {
  REPEAT_CHOICES,
  WEEK_ORDER,
  draftOf,
  intervalUnit,
  reminderOf,
  repeatLabel,
  withPresetDate,
  type ReminderDraft
} from '@renderer/shared/reminderDraft'
import { IconArrowLeft, IconBell, IconCalendar, IconChevronRight, IconClock, IconRepeat, IconSun } from '../icons'
import { notificationsDenied } from '../platform/reminderNotifications'
import { BottomSheet } from './BottomSheet'

const PRESET_ICONS = { later: IconClock, tomorrow: IconCalendar, weekend: IconCalendar, nextWeek: IconCalendar }

/** iOS-like switch (Figma « toggle »): 52 × 32, knob on the right when on. */
function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`flex h-8 w-[52px] shrink-0 items-center rounded-full px-1 transition-colors ${
        on ? 'justify-end bg-accent' : 'justify-start border border-m-border bg-m-raised'
      }`}
    >
      <span className={`h-6 w-6 rounded-full ${on ? 'bg-m-bg' : 'bg-m-muted'}`} />
    </button>
  )
}

function Radio({ on }: { on: boolean }): React.JSX.Element {
  return (
    <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-accent' : 'border-m-muted'}`}>
      {on && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
    </span>
  )
}

/** One 56 dp line of a grouped list. */
function OptionRow({
  icon,
  label,
  value,
  onPress,
  children
}: {
  icon: React.ReactNode
  label: string
  value?: string
  onPress?: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  const content = (
    <>
      <span className="text-m-text">{icon}</span>
      <span className="flex-1 truncate text-base">{label}</span>
      {value && <span className="truncate text-sm text-m-muted">{value}</span>}
      {children}
      {onPress && <IconChevronRight width={20} height={20} className="shrink-0 text-m-muted" />}
    </>
  )
  const className = 'flex min-h-14 w-full items-center gap-3.5 px-4 py-2 text-left'
  return onPress ? (
    <button type="button" onClick={onPress} className={`press-soft ${className}`}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  )
}

const Group = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div className="divide-y divide-m-border overflow-hidden rounded-2xl bg-m-raised">{children}</div>
)

function Stepper({ value, onChange }: { value: number; onChange: (value: number) => void }): React.JSX.Element {
  return (
    <span className="flex h-9 items-center rounded-xl bg-m-surface">
      <button type="button" aria-label="−" onClick={() => onChange(Math.max(1, value - 1))} className="h-9 w-10 text-lg text-m-muted">
        −
      </button>
      <span className="w-6 text-center font-medium">{value}</span>
      <button type="button" aria-label="+" onClick={() => onChange(Math.min(99, value + 1))} className="h-9 w-10 text-lg text-m-muted">
        +
      </button>
    </span>
  )
}

interface ReminderSheetProps {
  note: Note
  onClose: () => void
}

/**
 * The phone's reminder editor (Figma « Rappels », A4/A5). Presets save and
 * close at once (two taps for the usual case) and show the date they resolve
 * to; the rows below refine it (native date/time pickers, repeat, lead, all
 * day); a sentence reads the result back before « Enregistrer ».
 */
export function ReminderSheet({ note, onClose }: ReminderSheetProps): React.JSX.Element {
  const [now] = useState(() => Date.now())
  const [draft, setDraft] = useState(() => draftOf(note.reminder, now))
  const [view, setView] = useState<'main' | 'repeat' | 'lead'>('main')
  const [denied, setDenied] = useState(false)
  const patch = (changes: Partial<ReminderDraft>): void => setDraft((current) => ({ ...current, ...changes }))
  const preview = reminderOf(draft)

  useEffect(() => {
    void notificationsDenied().then(setDenied)
  }, [])

  const save = (reminder = preview): void => {
    window.aeronotes.setNoteReminder(note.id, armed(reminder, Date.now()))
    onClose()
  }

  const summary = (
    <p className="flex items-center gap-2 px-1 py-1 text-sm font-medium text-accent">
      <IconBell width={18} height={18} className="shrink-0" />
      {describeReminder(preview, now)}
    </p>
  )

  if (view === 'repeat') {
    return (
      <BottomSheet label={t('reminder.repeat')} onClose={onClose}>
        <div className="flex items-center gap-2 pb-3">
          <button type="button" aria-label={t('mobile.back')} onClick={() => setView('main')} className="press flex h-12 w-12 items-center justify-center rounded-full">
            <IconArrowLeft />
          </button>
          <p className="text-xl font-bold">{t('reminder.repeat')}</p>
        </div>
        <Group>
          {REPEAT_CHOICES.map((choice) => {
            const on = draft.repeat === choice
            return (
              <div key={choice} className={on && choice !== 'never' && choice !== 'workdays' ? 'bg-accent/15 pb-3' : ''}>
                <button type="button" onClick={() => patch({ repeat: choice })} className="flex min-h-[52px] w-full items-center gap-3.5 px-4 text-left">
                  <Radio on={on} />
                  <span className="flex-1 text-base">{repeatLabel(choice)}</span>
                </button>
                {on && choice === 'weekly' && (
                  <div className="grid grid-cols-7 gap-1.5 px-4">
                    {WEEK_ORDER.map((day) => {
                      const selected = draft.weekdays.includes(day)
                      return (
                        <button
                          key={day}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            // Never zero days: the last one stays.
                            patch({
                              weekdays: selected
                                ? draft.weekdays.length > 1
                                  ? draft.weekdays.filter((d) => d !== day)
                                  : draft.weekdays
                                : [...draft.weekdays, day]
                            })
                          }
                          className={`press aspect-square w-full max-w-11 justify-self-center rounded-full text-[15px] font-medium ${selected ? 'bg-accent text-m-bg' : 'bg-m-surface text-m-text'}`}
                        >
                          {new Date(2024, 0, 7 + day).toLocaleDateString(getLocale(), { weekday: 'narrow' })}
                        </button>
                      )
                    })}
                  </div>
                )}
                {on && choice !== 'never' && choice !== 'workdays' && (
                  <div className="mt-2.5 flex items-center gap-2.5 pl-[52px] text-sm">
                    <span>{t('repeat.interval')}</span>
                    <Stepper value={draft.interval} onChange={(interval) => patch({ interval })} />
                    <span>{t(`repeat.unit.${intervalUnit(choice)}`)}</span>
                  </div>
                )}
              </div>
            )
          })}
        </Group>
        {draft.repeat !== 'never' && (
          <div className="mt-3">
            <Group>
              <OptionRow icon={<IconCalendar />} label={t('reminder.ends')}>
                <input
                  type="date"
                  value={draft.until}
                  min={draft.day}
                  onChange={(e) => patch({ until: e.target.value })}
                  aria-label={t('reminder.ends')}
                  className="bg-transparent text-right text-sm text-m-muted outline-none"
                  style={{ colorScheme: 'dark' }}
                />
                {draft.until && (
                  <button type="button" onClick={() => patch({ until: '' })} className="text-sm text-accent">
                    {t('reminder.ends.never')}
                  </button>
                )}
              </OptionRow>
            </Group>
          </div>
        )}
        <div className="mt-3">{summary}</div>
        <button type="button" onClick={() => setView('main')} className="press mt-2 h-[52px] w-full rounded-full bg-accent text-base font-medium text-m-bg">
          OK
        </button>
      </BottomSheet>
    )
  }

  if (view === 'lead') {
    return (
      <BottomSheet label={t('reminder.lead')} onClose={onClose}>
        <div className="flex items-center gap-2 pb-3">
          <button type="button" aria-label={t('mobile.back')} onClick={() => setView('main')} className="press flex h-12 w-12 items-center justify-center rounded-full">
            <IconArrowLeft />
          </button>
          <p className="text-xl font-bold">{t('reminder.lead')}</p>
        </div>
        <Group>
          {LEAD_MINUTES_CHOICES.map((minutes) => (
            <button
              key={minutes}
              type="button"
              onClick={() => {
                patch({ lead: minutes })
                setView('main')
              }}
              className="flex min-h-[52px] w-full items-center gap-3.5 px-4 text-left"
            >
              <Radio on={draft.lead === minutes} />
              <span className="text-base">{t(`reminder.lead.${minutes as 0 | 5 | 15 | 60 | 1440}`)}</span>
            </button>
          ))}
        </Group>
      </BottomSheet>
    )
  }

  return (
    <BottomSheet label={t('reminder.menu')} onClose={onClose}>
      <div className="px-1 pb-3">
        <p className="text-xl font-bold">{t('reminder.menu')}</p>
        <p className="truncate text-[13px] text-m-muted">{note.title || t('note.untitled')}</p>
      </div>
      {denied && <p className="mb-3 rounded-2xl bg-m-danger/15 px-4 py-3 text-[13px] leading-snug text-m-danger">{t('reminder.permissionDenied')}</p>}

      <div className="grid grid-cols-2 gap-3">
        {reminderPresets(now).map((preset) => {
          const Icon = PRESET_ICONS[preset.key]
          return (
            <button
              key={preset.key}
              type="button"
              onClick={() => save(withPresetDate(draft, preset.at))}
              className="press-soft flex flex-col items-start gap-1 rounded-2xl bg-m-raised px-3.5 py-3 text-left"
            >
              <Icon width={20} height={20} className="text-accent" />
              <span className="text-[15px] font-medium">{t(`reminder.preset.${preset.key}`)}</span>
              <span className="text-[13px] text-m-muted">{formatReminderWhen(preset.at, false, now, false)}</span>
            </button>
          )
        })}
      </div>

      <div className="mt-3.5">
        <Group>
          {/* Native fields: a tap opens Android's own date and time pickers. */}
          <OptionRow icon={<IconCalendar />} label={t('reminder.date')}>
            <input
              type="date"
              value={draft.day}
              onChange={(e) => e.target.value && patch({ day: e.target.value })}
              aria-label={t('reminder.date')}
              className="bg-transparent text-right text-sm text-m-text outline-none"
              style={{ colorScheme: 'dark' }}
            />
          </OptionRow>
          {!draft.allDay && (
            <OptionRow icon={<IconClock />} label={t('reminder.time')}>
              <input
                type="time"
                value={draft.time}
                onChange={(e) => e.target.value && patch({ time: e.target.value })}
                aria-label={t('reminder.time')}
                className="bg-transparent text-right text-sm text-m-text outline-none"
                style={{ colorScheme: 'dark' }}
              />
            </OptionRow>
          )}
          <OptionRow icon={<IconSun />} label={t('reminder.allDay')} value={draft.allDay ? t('reminder.allDayHint') : undefined}>
            <Toggle on={draft.allDay} onChange={(allDay) => patch({ allDay })} label={t('reminder.allDay')} />
          </OptionRow>
          <OptionRow
            icon={<IconRepeat />}
            label={t('reminder.repeat')}
            value={preview.repeat ? describeRepeat(preview.repeat, preview.at) : t('repeat.never')}
            onPress={() => setView('repeat')}
          />
          <OptionRow
            icon={<IconBell />}
            label={t('reminder.lead')}
            value={t(`reminder.lead.${draft.lead as 0 | 5 | 15 | 60 | 1440}`)}
            onPress={() => setView('lead')}
          />
        </Group>
      </div>

      <div className="mt-3">{summary}</div>
      <div className="mt-2 flex gap-3">
        {note.reminder && (
          <button
            type="button"
            onClick={() => {
              window.aeronotes.setNoteReminder(note.id, undefined)
              onClose()
            }}
            className="press h-[52px] flex-1 rounded-full bg-m-raised text-base font-medium text-m-danger"
          >
            {t('reminder.removeShort')}
          </button>
        )}
        <button type="button" onClick={() => save()} className="press h-[52px] flex-[2] rounded-full bg-accent text-base font-medium text-m-bg">
          {t('reminder.save')}
        </button>
      </div>
    </BottomSheet>
  )
}
