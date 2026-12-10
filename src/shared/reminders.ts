import type { JSONContent } from '@tiptap/core'
import type { LineReminder, Note, Reminder, RepeatRule } from './types'
import { getLocale, t } from './i18n'

/**
 * Every rule about reminders, shared by the desktop (scheduler, dock, popover)
 * and the phone (notifications, sheets, lists). Pure functions on plain data:
 * the store applies their results, the UIs only read them.
 *
 * Time arithmetic goes through `Date` setters, never by adding 24 h, so an
 * occurrence keeps its wall-clock time across daylight-saving changes.
 */

/** An all-day reminder is notified at this local hour (fixed: one sensible default beats a setting). */
export const ALL_DAY_NOTIFY_HOUR = 9

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
/** Loop guard of the occurrence searches: far more than any real rule needs. */
const MAX_STEPS = 2000

export type ReminderList = 'today' | 'scheduled' | 'overdue' | 'done'
export const REMINDER_LISTS: ReminderList[] = ['today', 'scheduled', 'overdue', 'done']

/** Lead times offered by the editors, in minutes (0 = at the time itself). */
export const LEAD_MINUTES_CHOICES = [0, 5, 15, 60, 1440]

/** The weekly rule offered as « jours ouvrés » / « weekdays ». */
export const WORKDAYS = [1, 2, 3, 4, 5]

// #region Date helpers

export function startOfDay(timestamp: number): number {
  const date = new Date(timestamp)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function addDays(timestamp: number, days: number): number {
  const date = new Date(timestamp)
  date.setDate(date.getDate() + days)
  return date.getTime()
}

/** The day of `timestamp` at `hour`:`minute`, local time. */
export function atTime(timestamp: number, hour: number, minute = 0): number {
  const date = new Date(timestamp)
  date.setHours(hour, minute, 0, 0)
  return date.getTime()
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function dayDiff(from: number, to: number): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / (24 * HOUR_MS))
}

/** Same day of month `months` later, clamped to the month's last day (31 Jan + 1 → 28/29 Feb). */
function addMonthsClamped(timestamp: number, months: number): number {
  const date = new Date(timestamp)
  const day = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + months)
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  date.setDate(Math.min(day, lastDay))
  return date.getTime()
}

/** Monday of the week holding `timestamp`, at midnight. */
function startOfWeek(timestamp: number): number {
  const day = startOfDay(timestamp)
  return addDays(day, -((new Date(day).getDay() + 6) % 7))
}

// #endregion

// #region State of a reminder

export const isDone = (reminder: Reminder): boolean => reminder.doneAt !== undefined

/**
 * When the notification for the current occurrence is due, or undefined once
 * the reminder is done. A snooze replaces the occurrence's own time.
 */
export function fireTime(reminder: Reminder): number | undefined {
  if (isDone(reminder)) return undefined
  if (reminder.snoozedUntil !== undefined) return reminder.snoozedUntil
  const base = reminder.allDay ? atTime(reminder.at, ALL_DAY_NOTIFY_HOUR) : reminder.at
  return base - (reminder.leadMinutes ?? 0) * MINUTE_MS
}

/** What the UI shows: the snooze time when snoozed (it then has a time of day), else the occurrence. */
export function displayedTime(reminder: Reminder): { at: number; allDay: boolean } {
  if (reminder.snoozedUntil !== undefined) return { at: reminder.snoozedUntil, allDay: false }
  return { at: reminder.at, allDay: Boolean(reminder.allDay) }
}

/** Late once its time has passed — or, without a time, once its whole day is over. */
export function isOverdue(reminder: Reminder, now: number): boolean {
  if (isDone(reminder)) return false
  const { at, allDay } = displayedTime(reminder)
  return (allDay ? addDays(startOfDay(at), 1) : at) <= now
}

/** Belongs to « Aujourd'hui »: due today, or late (late ones never drop out of today). */
export function isDueToday(reminder: Reminder, now: number): boolean {
  if (isDone(reminder)) return false
  return isOverdue(reminder, now) || dayDiff(now, displayedTime(reminder).at) === 0
}

// #endregion

// #region Recurrence

/**
 * First occurrence of `rule` strictly after `after`, starting from the
 * occurrence `anchor` (whose time of day every occurrence keeps). Undefined
 * once past `rule.until`.
 */
export function nextOccurrence(anchor: number, rule: RepeatRule, after: number): number | undefined {
  const interval = Math.max(1, Math.floor(rule.interval || 1))
  const anchorDate = new Date(anchor)
  const [hours, minutes] = [anchorDate.getHours(), anchorDate.getMinutes()]
  let candidate: number | undefined

  if (rule.freq === 'week') {
    const weekdays = rule.weekdays?.length ? rule.weekdays : [anchorDate.getDay()]
    const firstWeek = startOfWeek(anchor)
    let day = startOfDay(Math.max(anchor, after))
    for (let step = 0; step < MAX_STEPS && candidate === undefined; step++, day = addDays(day, 1)) {
      const time = atTime(day, hours, minutes)
      if (time <= after || time <= anchor) continue
      const weekIndex = Math.round(dayDiff(firstWeek, startOfWeek(day)) / 7)
      if (weekIndex % interval === 0 && weekdays.includes(new Date(day).getDay())) candidate = time
    }
  } else {
    const stepOf = (k: number): number => {
      if (rule.freq === 'day') return addDays(anchor, k * interval)
      return addMonthsClamped(anchor, k * interval * (rule.freq === 'year' ? 12 : 1))
    }
    // Jump close to `after` first, then walk: a daily rule started years ago stays cheap.
    const unitDays = rule.freq === 'day' ? 1 : rule.freq === 'month' ? 28 : 365
    let k = Math.max(1, Math.floor(dayDiff(anchor, after) / (unitDays * interval)) - 1)
    for (let step = 0; step < MAX_STEPS; step++, k++) {
      const time = stepOf(k)
      if (time > after) {
        candidate = time
        break
      }
    }
  }

  if (candidate === undefined) return undefined
  if (rule.until !== undefined && candidate >= addDays(startOfDay(rule.until), 1)) return undefined
  return candidate
}

/**
 * The reminder once completed. A repeating one moves to its next occurrence
 * after today/now (late occurrences are skipped, not replayed one by one);
 * past its end date, or without a rule, it is simply marked done.
 */
export function completed(reminder: Reminder, now: number): Reminder {
  const { snoozedUntil: _snooze, notifiedAt: _notified, doneAt: _done, ...rest } = reminder
  if (reminder.repeat) {
    const after = Math.max(reminder.at, reminder.allDay ? startOfDay(now) : now)
    const next = nextOccurrence(reminder.at, reminder.repeat, after)
    if (next !== undefined) return { ...rest, at: next }
  }
  return { ...rest, doneAt: now }
}

/** The reminder snoozed until `until`: rings again then, and counts as pending again. */
export function snoozed(reminder: Reminder, until: number): Reminder {
  const { notifiedAt: _notified, doneAt: _done, ...rest } = reminder
  return { ...rest, snoozedUntil: until }
}

/**
 * A reminder the user just set, ready to ring: done/snooze/notified marks
 * dropped. One whose notification time is already past (« aujourd'hui » set
 * at 15:00, notified at 9:00) counts as notified: ringing the instant it is
 * created would only echo what the user just typed.
 */
export function armed(reminder: Reminder, now: number): Reminder {
  const { snoozedUntil: _snooze, notifiedAt: _notified, doneAt: _done, ...fresh } = reminder
  const due = fireTime(fresh)
  return due !== undefined && due <= now ? { ...fresh, notifiedAt: now } : fresh
}

/**
 * Notes written by AeroNotes ≤ 0.7 carry `dueAt`/`remindedAt`. Any `dueAt`
 * still present was written by such a version (newer ones never write it),
 * so it wins over an existing `reminder`.
 */
export function normalizeLegacyReminder<T extends Pick<Note, 'dueAt' | 'remindedAt' | 'reminder'>>(note: T): T {
  if (note.dueAt === undefined && note.remindedAt === undefined) return note
  const { dueAt, remindedAt, ...rest } = note
  if (dueAt === undefined) return rest as T
  return { ...rest, reminder: { at: dueAt, ...(remindedAt !== undefined && { notifiedAt: remindedAt }) } } as T
}

// #endregion

// #region Presets

export type PresetKey = 'later' | 'tomorrow' | 'weekend' | 'nextWeek'

/** Snooze lengths offered by the alarm (Figma A8 · D5), in minutes. */
export const ALARM_SNOOZE_MINUTES = [5, 10, 30, 60]
/** An unanswered alarm goes quiet after this and leaves the plain notification. */
export const ALARM_RING_MS = 5 * MINUTE_MS

/** Rounded up to the next quarter hour, so presets never read « 14:07 ». */
function roundUpToQuarter(timestamp: number): number {
  const quarter = 15 * MINUTE_MS
  return Math.ceil(timestamp / quarter) * quarter
}

/**
 * One-tap choices of the editors, each with the date it resolves to — the UI
 * shows that date, never just the word (« Ce week-end » means nothing on a Saturday).
 */
export function reminderPresets(now: number): { key: PresetKey; at: number }[] {
  const weekday = new Date(now).getDay()
  const daysToSaturday = weekday === 6 ? 7 : 6 - weekday
  const daysToMonday = (8 - weekday) % 7 || 7
  return [
    { key: 'later', at: new Date(now).getHours() < 17 ? atTime(now, 18) : roundUpToQuarter(now + 3 * HOUR_MS) },
    { key: 'tomorrow', at: atTime(addDays(now, 1), 9) },
    { key: 'weekend', at: atTime(addDays(now, daysToSaturday), 10) },
    { key: 'nextWeek', at: atTime(addDays(now, daysToMonday), 9) }
  ]
}

export type SnoozeKey = 'in10min' | 'in1h' | 'tonight' | 'tomorrow'

/** Snooze choices of notifications and lists; « ce soir » only while the evening is still ahead. */
export function snoozeOptions(now: number): { key: SnoozeKey; at: number }[] {
  const options: { key: SnoozeKey; at: number }[] = [
    { key: 'in10min', at: now + 10 * MINUTE_MS },
    { key: 'in1h', at: now + HOUR_MS }
  ]
  if (new Date(now).getHours() < 17) options.push({ key: 'tonight', at: atTime(now, 18) })
  options.push({ key: 'tomorrow', at: atTime(addDays(now, 1), 9) })
  return options
}

// #endregion

// #region Labels

const capitalize = (text: string): string => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1)

/**
 * Short date of a reminder, relative when close: « 15:00 » (today), « Demain 9:00 »,
 * « Ven. 28 · 9:00 » (this week), « 1 déc. · 9:00 », « Hier », « Auj. » (all day).
 * `relativeWords: false` keeps « Jeu. 26 · 9:00 » for tomorrow/yesterday: next to a
 * label that already says « Demain », the date is what the user needs.
 */
export function formatReminderWhen(at: number, allDay: boolean, now: number, relativeWords = true): string {
  const locale = getLocale()
  const date = new Date(at)
  const time = allDay ? '' : date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const days = dayDiff(now, at)
  if (days === 0) return allDay ? t('reminder.today') : time
  if (relativeWords && (days === 1 || days === -1)) {
    const word = t(days === 1 ? 'reminder.tomorrowShort' : 'reminder.yesterday')
    return allDay ? word : `${word} ${time}`
  }
  const day =
    days >= -1 && days < 7
      ? capitalize(date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' }))
      : date.toLocaleDateString(locale, {
          day: 'numeric',
          month: 'short',
          ...(date.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' })
        })
  return allDay ? day : `${day} · ${time}`
}

/** The chip of a note: its displayed time, relative to now. */
export function formatReminder(reminder: Reminder, now: number): string {
  const { at, allDay } = displayedTime(reminder)
  return formatReminderWhen(at, allDay, now)
}

/** Short weekday names in `days` order (0 = Sunday), joined the locale's way: « lun. et jeu. ». */
function weekdayList(days: number[]): string {
  const locale = getLocale()
  // 7 Jan 2024 was a Sunday: day d of that week has getDay() === d.
  const names = [...days]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((d) => new Date(2024, 0, 7 + d).toLocaleDateString(locale, { weekday: 'short' }))
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names)
}

/** The rule in words, as a sentence start: « Chaque jour », « Jours ouvrés », « Chaque lun. et jeu. ». */
export function describeRepeat(rule: RepeatRule, anchor: number): string {
  return capitalize(repeatWords(rule, anchor))
}

/** The rule in lower-case words, to sit mid-sentence (the dictionaries hold them that way). */
function repeatWords(rule: RepeatRule, anchor: number): string {
  const n = Math.max(1, rule.interval)
  if (rule.freq === 'day') return n === 1 ? t('repeat.daily') : t('repeat.everyNDays', { n })
  if (rule.freq === 'month') return n === 1 ? t('repeat.monthly') : t('repeat.everyNMonths', { n })
  if (rule.freq === 'year') return n === 1 ? t('repeat.yearly') : t('repeat.everyNYears', { n })
  const days = rule.weekdays?.length ? rule.weekdays : [new Date(anchor).getDay()]
  const isWorkdays = days.length === WORKDAYS.length && WORKDAYS.every((d) => days.includes(d))
  if (n === 1 && isWorkdays) return t('repeat.workdays')
  return n === 1
    ? t('repeat.weeklyOn', { days: weekdayList(days) })
    : t('repeat.everyNWeeksOn', { n, days: weekdayList(days) })
}

/** Full sentence of a reminder: « Ven. 28 · 9:00, puis chaque lun. et jeu. ». */
export function describeReminder(reminder: Reminder, now: number): string {
  const when = formatReminder(reminder, now)
  return reminder.repeat ? t('reminder.thenRepeat', { when, repeat: repeatWords(reminder.repeat, reminder.at) }) : when
}

// #endregion

/// #region Reminders of a note: its own and its checklist lines'

/** Points at one reminder: a note's own, or one of its checklist lines'. */
export interface ReminderRef {
  noteId: string
  /** The `LineReminder.id` of a checklist line; absent for the note's own reminder. */
  lineId?: string
}

/** One reminder as the lists, notifications and alarms show it. */
export interface ReminderEntry extends ReminderRef {
  /** Unique across every reminder (see `reminderKey`). */
  key: string
  note: Note
  /** What the reminder is about: the line's text, or the note's title. */
  text: string
  reminder: Reminder
}

export const reminderKey = (ref: ReminderRef): string => (ref.lineId ? `${ref.noteId}/${ref.lineId}` : ref.noteId)

/** Inverse of `reminderKey`. */
export function refOfKey(key: string): ReminderRef {
  const slash = key.indexOf('/')
  return slash < 0 ? { noteId: key } : { noteId: key.slice(0, slash), lineId: key.slice(slash + 1) }
}

function textOf(node: JSONContent | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.text ?? ''
  return (node.content ?? []).map(textOf).join('')
}

export interface LineReminderInfo {
  id: string
  /** Text of the line itself (its first paragraph), without nested items. */
  text: string
  checked: boolean
  reminder: LineReminder
}

/** Checklist lines of `content` carrying a reminder, in document order (nested ones included). */
export function lineReminders(content: JSONContent | undefined): LineReminderInfo[] {
  const found: LineReminderInfo[] = []
  const walk = (node: JSONContent): void => {
    const reminder = node.type === 'taskItem' ? (node.attrs?.reminder as LineReminder | null | undefined) : undefined
    if (reminder?.id) {
      found.push({ id: reminder.id, text: textOf(node.content?.[0]).trim(), checked: Boolean(node.attrs?.checked), reminder })
    }
    node.content?.forEach(walk)
  }
  if (content) walk(content)
  return found
}

/**
 * Attributes of a checklist line once its reminder is `reminder` (undefined =
 * removed). The box follows the reminder: ticked once done, unticked while
 * pending (a repeating one is never ticked: it moves to its next occurrence).
 * Without a reminder the box keeps its state.
 */
export function lineAttrsWith(attrs: Record<string, unknown>, lineId: string, reminder: Reminder | undefined): Record<string, unknown> {
  if (!reminder) return { ...attrs, reminder: null }
  return { ...attrs, reminder: { ...reminder, id: lineId }, checked: isDone(reminder) }
}

/** `content` with the reminder of line `lineId` replaced; undefined when no line has that id. */
export function withLineReminder(content: JSONContent, lineId: string, reminder: Reminder | undefined): JSONContent | undefined {
  let found = false
  const visit = (node: JSONContent): JSONContent => {
    if (!found && node.type === 'taskItem' && (node.attrs?.reminder as LineReminder | null | undefined)?.id === lineId) {
      found = true
      return { ...node, attrs: lineAttrsWith(node.attrs ?? {}, lineId, reminder) }
    }
    return node.content ? { ...node, content: node.content.map(visit) } : node
  }
  const next = visit(content)
  return found ? next : undefined
}

/** The reminder of `note` that `lineId` points at (the note's own without it), if it still exists. */
export function reminderIn(note: Note, lineId?: string): Reminder | undefined {
  if (!lineId) return note.reminder
  return lineReminders(note.content).find((line) => line.id === lineId)?.reminder
}

/** Every reminder of the notes not in the trash: each note's own first, then its lines' in order. */
export function reminderEntries(notes: Note[]): ReminderEntry[] {
  const entries: ReminderEntry[] = []
  for (const note of notes) {
    if (note.deletedAt) continue
    if (note.reminder) entries.push({ key: note.id, noteId: note.id, note, text: note.title, reminder: note.reminder })
    for (const line of lineReminders(note.content)) {
      const ref = { noteId: note.id, lineId: line.id }
      entries.push({ ...ref, key: reminderKey(ref), note, text: line.text, reminder: line.reminder })
    }
  }
  return entries
}

/** The entry `ref` points at, if that reminder still exists. */
export function findEntry(notes: Note[], ref: ReminderRef): ReminderEntry | undefined {
  const note = notes.find((n) => n.id === ref.noteId)
  if (!note) return undefined
  const key = reminderKey(ref)
  return reminderEntries([note]).find((entry) => entry.key === key)
}

/** Pending reminders of one note (its own and its lines'): the count its header shows. */
export function pendingCount(note: Note): number {
  return reminderEntries([note]).filter((entry) => !isDone(entry.reminder)).length
}

// #endregion

// #region Lists

/** Reminders of a smart list, in the order it shows them (soonest first; latest completion first for « done »). */
export function entriesInList(list: ReminderList, notes: Note[], now: number): ReminderEntry[] {
  const entries = reminderEntries(notes)
  if (list === 'done') {
    return entries.filter((e) => isDone(e.reminder)).sort((a, b) => (b.reminder.doneAt ?? 0) - (a.reminder.doneAt ?? 0))
  }
  const keep = {
    today: (r: Reminder) => isDueToday(r, now),
    scheduled: (r: Reminder) => !isDone(r),
    overdue: (r: Reminder) => isOverdue(r, now)
  }[list]
  return entries.filter((e) => keep(e.reminder)).sort((a, b) => displayedTime(a.reminder).at - displayedTime(b.reminder).at)
}

export interface ReminderGroup {
  key: string
  /** Section title; empty when the list is a single section (the screen title says it already). */
  label: string
  /** Section of late reminders (shown in red). */
  late: boolean
  entries: ReminderEntry[]
}

/**
 * A smart list cut into sections: late ones first, then « later today » for
 * Today, one section per day for Scheduled.
 */
export function groupedList(list: ReminderList, notes: Note[], now: number): ReminderGroup[] {
  const items = entriesInList(list, notes, now)
  if (items.length === 0) return []
  if (list === 'done' || list === 'overdue') return [{ key: list, label: '', late: list === 'overdue', entries: items }]

  const groups: ReminderGroup[] = []
  const late = items.filter((e) => isOverdue(e.reminder, now))
  if (late.length > 0) groups.push({ key: 'late', label: t('reminders.group.overdue'), late: true, entries: late })
  const upcoming = items.filter((e) => !isOverdue(e.reminder, now))
  if (list === 'today') {
    if (upcoming.length > 0) groups.push({ key: 'today', label: t('reminders.group.laterToday'), late: false, entries: upcoming })
    return groups
  }
  for (const entry of upcoming) {
    const day = startOfDay(displayedTime(entry.reminder).at)
    const key = String(day)
    let group = groups.find((g) => g.key === key)
    if (!group) {
      const label = dayDiff(now, day) === 0 ? t('reminders.list.today') : capitalize(formatReminderWhen(day, true, now))
      group = { key, label, late: false, entries: [] }
      groups.push(group)
    }
    group.entries.push(entry)
  }
  return groups
}

export function countInLists(notes: Note[], now: number): Record<ReminderList, number> {
  return {
    today: entriesInList('today', notes, now).length,
    scheduled: entriesInList('scheduled', notes, now).length,
    overdue: entriesInList('overdue', notes, now).length,
    done: entriesInList('done', notes, now).length
  }
}

// #endregion

// #region Quick-add phrase

const WEEKDAY_WORDS: [RegExp, number][] = [
  [/dimanches?|sundays?/, 0],
  [/lundis?|mondays?/, 1],
  [/mardis?|tuesdays?/, 2],
  [/mercredis?|wednesdays?/, 3],
  [/jeudis?|thursdays?/, 4],
  [/vendredis?|fridays?/, 5],
  [/samedis?|saturdays?/, 6]
]
const WEEKDAY_SOURCE = WEEKDAY_WORDS.map(([re]) => re.source).join('|')

const weekdayOf = (word: string): number => WEEKDAY_WORDS.find(([re]) => new RegExp(`^(?:${re.source})$`, 'i').test(word))?.[1] ?? 1

/**
 * Reads a date out of a quick-add phrase (French or English): « Appeler Paul
 * demain à 14 h », « sport chaque lundi 19h », « call mum tomorrow 9am ».
 * Returns the phrase without the date words as the title, and the reminder
 * it describes — none when the phrase holds no date at all.
 */
export function parseReminderPhrase(text: string, now: number): { title: string; reminder?: Reminder } {
  let rest = ` ${text} `
  const take = (re: RegExp): RegExpMatchArray | null => {
    const match = rest.match(re)
    if (match) rest = rest.replace(match[0], ' ')
    return match
  }

  let repeat: RepeatRule | undefined
  let dayOffset: number | undefined
  let weekday: number | undefined
  let hour: number | undefined
  let minute = 0

  const repeatMatch = take(
    new RegExp(`\\s(?:chaque|tous les|toutes les|every)\\s+(jours?|days?|semaines?|weeks?|mois|months?|années?|ans|years?|${WEEKDAY_SOURCE})(?=\\s)`, 'i')
  )
  if (repeatMatch) {
    const unit = repeatMatch[1].toLowerCase()
    if (/^(jours?|days?)$/.test(unit)) repeat = { freq: 'day', interval: 1 }
    else if (/^(semaines?|weeks?)$/.test(unit)) repeat = { freq: 'week', interval: 1 }
    else if (/^(mois|months?)$/.test(unit)) repeat = { freq: 'month', interval: 1 }
    else if (/^(années?|ans|years?)$/.test(unit)) repeat = { freq: 'year', interval: 1 }
    else {
      weekday = weekdayOf(unit)
      repeat = { freq: 'week', interval: 1, weekdays: [weekday] }
    }
  } else if (take(/\s(?:daily|quotidien)(?=\s)/i)) repeat = { freq: 'day', interval: 1 }

  if (take(/\s(?:après-demain|apres-demain|day after tomorrow)(?=\s)/i)) dayOffset = 2
  else if (take(/\s(?:demain|tomorrow)(?=\s)/i)) dayOffset = 1
  else if (take(/\s(?:aujourd'hui|aujourd’hui|today)(?=\s)/i)) dayOffset = 0
  else if (take(/\s(?:ce soir|tonight)(?=\s)/i)) {
    dayOffset = 0
    hour = 18
  }
  if (weekday === undefined) {
    const dayMatch = take(new RegExp(`\\s(?:next\\s+)?(${WEEKDAY_SOURCE})(?:\\s+prochain)?(?=\\s)`, 'i'))
    if (dayMatch) weekday = weekdayOf(dayMatch[1])
  }

  const time24 = take(/\s(?:à|a|at|vers)?\s*([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?(?=\s)/i)
  const time12 = time24 ? null : take(/\s(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)(?=\s)/i)
  if (time24) {
    hour = Number(time24[1])
    minute = Number(time24[2] ?? 0)
  } else if (time12) {
    hour = (Number(time12[1]) % 12) + (time12[3].toLowerCase() === 'pm' ? 12 : 0)
    minute = Number(time12[2] ?? 0)
  } else if (take(/\s(?:à midi|midi|at noon|noon)(?=\s)/i)) hour = 12

  const title = rest.replace(/\s+/g, ' ').replace(/[\s,;:–-]+$/, '').trim() || text.trim()
  if (repeat === undefined && dayOffset === undefined && weekday === undefined && hour === undefined) return { title }

  let day = startOfDay(now)
  if (dayOffset !== undefined) day = addDays(day, dayOffset)
  else if (weekday !== undefined) {
    let ahead = (weekday - new Date(now).getDay() + 7) % 7
    // « lundi » said on a Monday: today if a later time is given, else next week.
    if (ahead === 0 && (hour === undefined || atTime(now, hour, minute) <= now)) ahead = 7
    day = addDays(day, ahead)
  }

  if (hour === undefined) return { title, reminder: { at: day, allDay: true, ...(repeat && { repeat }) } }
  let at = atTime(day, hour, minute)
  // A bare time already past today means tomorrow.
  if (at <= now && dayOffset === undefined && weekday === undefined) at = addDays(at, 1)
  return { title, reminder: { at, ...(repeat && { repeat }) } }
}

// #endregion
