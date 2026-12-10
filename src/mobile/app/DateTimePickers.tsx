import { useState } from 'react'
import { getLocale, t } from '@shared/i18n'
import { WEEK_ORDER, fromDayInput, toDayInput } from '@renderer/shared/reminderDraft'
import { IconChevronRight } from '@renderer/icons'

/*
 * The reminder sheet's own date and time pickers. The WebView's native ones
 * open the system's old dialogs, which look nothing like the app (and, on
 * HyperOS, like Android of fifteen years ago). Values use the same strings as
 * the inputs they replace: `YYYY-MM-DD` and `HH:mm`, local time.
 */

const pad = (value: number): string => String(value).padStart(2, '0')

interface CalendarPickerProps {
  /** Selected day, `YYYY-MM-DD`. */
  value: string
  /** Earliest day that can be picked, `YYYY-MM-DD`. */
  min?: string
  onPick: (day: string) => void
}

/** A month grid, Monday first like the repeat rows; the arrows change month. */
export function CalendarPicker({ value, min, onPick }: CalendarPickerProps): React.JSX.Element {
  const selected = new Date(fromDayInput(value))
  const [month, setMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1))
  const today = toDayInput(Date.now())

  // Leading blanks up to the first day's column, then the month's days.
  const lead = WEEK_ORDER.indexOf(month.getDay())
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells: Array<string | null> = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => toDayInput(new Date(month.getFullYear(), month.getMonth(), i + 1).getTime()))
  ]
  const monthLabel = month.toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' })
  const shift = (delta: number): void => setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1))

  return (
    <div className="rounded-2xl bg-m-raised px-3 pt-2 pb-3">
      <div className="flex items-center">
        <button type="button" aria-label={t('picker.previousMonth')} onClick={() => shift(-1)} className="press flex h-11 w-11 items-center justify-center rounded-full">
          <IconChevronRight width={20} height={20} className="rotate-180" />
        </button>
        <p className="flex-1 text-center text-base font-semibold first-letter:uppercase">{monthLabel}</p>
        <button type="button" aria-label={t('picker.nextMonth')} onClick={() => shift(1)} className="press flex h-11 w-11 items-center justify-center rounded-full">
          <IconChevronRight width={20} height={20} />
        </button>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center text-xs text-m-muted">
        {WEEK_ORDER.map((day) => (
          <span key={day} className="py-1.5">
            {new Date(2024, 0, 7 + day).toLocaleDateString(getLocale(), { weekday: 'narrow' })}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((day, index) => {
          if (!day) return <span key={`blank-${index}`} />
          const isSelected = day === value
          const disabled = min !== undefined && day < min
          return (
            <button
              key={day}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => onPick(day)}
              className={`press mx-auto flex h-10 w-10 items-center justify-center rounded-full text-[15px] disabled:opacity-30 ${
                isSelected ? 'bg-accent font-semibold text-m-bg' : day === today ? 'border border-accent text-accent' : 'text-m-text'
              }`}
            >
              {Number(day.slice(8))}
            </button>
          )
        })}
      </div>
    </div>
  )
}

interface TimePickerProps {
  /** Selected time, `HH:mm`. */
  value: string
  onPick: (time: string) => void
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
const MINUTES = Array.from({ length: 12 }, (_, index) => index * 5)

/**
 * Hour then minute, each a grid of chips: two taps, no dial to aim at. Minutes
 * go by five; a time read from a sentence (« dans 7 min ») keeps its exact
 * minute until another one is picked.
 */
export function TimePicker({ value, onPick }: TimePickerProps): React.JSX.Element {
  const [hour, minute] = value.split(':').map(Number)
  const chip = (selected: boolean): string =>
    `press h-11 rounded-xl text-[15px] font-medium ${selected ? 'bg-accent text-m-bg' : 'bg-m-surface text-m-text'}`

  return (
    <div className="rounded-2xl bg-m-raised px-3 pt-3 pb-3">
      <p className="pb-3 text-center text-4xl font-bold tabular-nums">
        {pad(hour)}:{pad(minute)}
      </p>
      <p className="px-1 pb-1.5 text-xs text-m-muted">{t('picker.hour')}</p>
      <div className="grid grid-cols-6 gap-1.5">
        {HOURS.map((h) => (
          <button key={h} type="button" aria-pressed={h === hour} onClick={() => onPick(`${pad(h)}:${pad(minute)}`)} className={chip(h === hour)}>
            {pad(h)}
          </button>
        ))}
      </div>
      <p className="px-1 pt-3 pb-1.5 text-xs text-m-muted">{t('picker.minute')}</p>
      <div className="grid grid-cols-6 gap-1.5">
        {MINUTES.map((m) => (
          <button key={m} type="button" aria-pressed={m === minute} onClick={() => onPick(`${pad(hour)}:${pad(m)}`)} className={chip(m === minute)}>
            :{pad(m)}
          </button>
        ))}
      </div>
    </div>
  )
}
