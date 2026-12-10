import type { Reminder, RepeatRule } from '@shared/types'
import { getLocale, t } from '@shared/i18n'
import { WORKDAYS, reminderPresets, startOfDay } from '@shared/reminders'

/**
 * Form state of the reminder editors (desktop popover and phone sheet): the
 * values as the native date/time inputs hold them, turned into a `Reminder`
 * only on save. Both editors share it so they offer exactly the same choices.
 */

export type RepeatChoice = 'never' | 'daily' | 'workdays' | 'weekly' | 'monthly' | 'yearly'
export const REPEAT_CHOICES: RepeatChoice[] = ['never', 'daily', 'workdays', 'weekly', 'monthly', 'yearly']

export interface ReminderDraft {
  /** `YYYY-MM-DD`, local. */
  day: string
  /** `HH:mm`, local; ignored when allDay. */
  time: string
  allDay: boolean
  repeat: RepeatChoice
  interval: number
  weekdays: number[]
  /** `YYYY-MM-DD`, or '' when it never ends. */
  until: string
  lead: number
  alarm: boolean
}

const pad = (n: number): string => String(n).padStart(2, '0')

export function toDayInput(timestamp: number): string {
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function toTimeInput(timestamp: number): string {
  const date = new Date(timestamp)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** `YYYY-MM-DD` → local midnight. */
export function fromDayInput(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

function repeatChoiceOf(rule: RepeatRule | undefined): RepeatChoice {
  if (!rule) return 'never'
  if (rule.freq === 'day') return 'daily'
  if (rule.freq === 'month') return 'monthly'
  if (rule.freq === 'year') return 'yearly'
  const days = rule.weekdays ?? []
  const isWorkdays = days.length === WORKDAYS.length && WORKDAYS.every((d) => days.includes(d))
  return rule.interval === 1 && isWorkdays ? 'workdays' : 'weekly'
}

/** The form for an existing reminder, or for a new one (tomorrow 9:00). */
export function draftOf(reminder: Reminder | undefined, now: number): ReminderDraft {
  const at = reminder?.at ?? reminderPresets(now)[1].at
  return {
    day: toDayInput(at),
    time: reminder?.allDay ? '09:00' : toTimeInput(at),
    allDay: Boolean(reminder?.allDay),
    repeat: repeatChoiceOf(reminder?.repeat),
    interval: reminder?.repeat?.interval ?? 1,
    weekdays: reminder?.repeat?.weekdays ?? [new Date(at).getDay()],
    until: reminder?.repeat?.until !== undefined ? toDayInput(reminder.repeat.until) : '',
    lead: reminder?.leadMinutes ?? 0,
    alarm: Boolean(reminder?.alarm)
  }
}

function ruleOf(draft: ReminderDraft): RepeatRule | undefined {
  const until = draft.until ? { until: fromDayInput(draft.until) } : {}
  const interval = Math.max(1, Math.floor(draft.interval) || 1)
  switch (draft.repeat) {
    case 'never':
      return undefined
    case 'daily':
      return { freq: 'day', interval, ...until }
    case 'workdays':
      return { freq: 'week', interval: 1, weekdays: WORKDAYS, ...until }
    case 'weekly':
      return { freq: 'week', interval, weekdays: draft.weekdays, ...until }
    case 'monthly':
      return { freq: 'month', interval, ...until }
    case 'yearly':
      return { freq: 'year', interval, ...until }
  }
}

export function reminderOf(draft: ReminderDraft): Reminder {
  const day = fromDayInput(draft.day)
  const [hours, minutes] = draft.time.split(':').map(Number)
  const at = draft.allDay ? startOfDay(day) : new Date(day).setHours(hours || 0, minutes || 0, 0, 0)
  const repeat = ruleOf(draft)
  return {
    at,
    ...(draft.allDay && { allDay: true }),
    ...(repeat && { repeat }),
    ...(draft.lead > 0 && { leadMinutes: draft.lead }),
    ...(draft.alarm && { alarm: true })
  }
}

/** A preset changes the date only: the repeat rule, lead and alarm already chosen stay. */
export function withPresetDate(draft: ReminderDraft, at: number): Reminder {
  const { repeat, leadMinutes, alarm } = reminderOf(draft)
  return { at, ...(repeat && { repeat }), ...(leadMinutes && { leadMinutes }), ...(alarm && { alarm }) }
}

/**
 * A typed sentence (« demain 9h chaque lundi ») gives the date and the
 * repeat; the lead and alarm chosen in the form stay.
 */
export function withPhrase(draft: ReminderDraft, parsed: Reminder): Reminder {
  const { leadMinutes, alarm } = reminderOf(draft)
  return { ...parsed, ...(leadMinutes && { leadMinutes }), ...(alarm && { alarm }) }
}

/** Unit word of the interval stepper for a repeat choice. */
export function intervalUnit(choice: RepeatChoice): 'day' | 'week' | 'month' | 'year' {
  return choice === 'daily' ? 'day' : choice === 'monthly' ? 'month' : choice === 'yearly' ? 'year' : 'week'
}

/** Label of a repeat choice, as a sentence start (« Chaque jour »). */
export function repeatLabel(choice: RepeatChoice): string {
  const text = t(`repeat.${choice}`)
  return text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1)
}

/** Days of the week in display order (Monday first), 0 = Sunday. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
