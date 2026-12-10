import { App } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications'
import { getLocale, t } from '@shared/i18n'
import { describeRepeat, fireTime, refOfKey, reminderEntries, type ReminderEntry, type ReminderRef } from '@shared/reminders'
import type { Note } from '@shared/types'

const CHANNEL_ID = 'reminders'
const ACTION_TYPE_ID = 'reminder'
/** Notes change on every keystroke; the alarm set only needs to follow at rest. */
const RESCHEDULE_DEBOUNCE_MS = 1_000
const SNOOZE_MS = 10 * 60_000
const BODY_MAX_CHARS = 300

/** The native side of alarms (android/…/ReminderAlarmPlugin.java). */
interface ReminderAlarmPlugin {
  sync(options: { alarms: { id: number; key: string; at: number; title: string; body: string }[] }): Promise<void>
  dismiss(options: { id: number }): Promise<void>
  fullScreenAllowed(): Promise<{ allowed: boolean }>
  openFullScreenSettings(): Promise<void>
  addListener(event: 'alarm', listener: (data: { key: string; id: number }) => void): Promise<{ remove: () => Promise<void> }>
}

const ReminderAlarm = registerPlugin<ReminderAlarmPlugin>('ReminderAlarm')

/** What the app shell does when a notification is tapped, « Plus tard… » is chosen, or an alarm rings. */
export interface ReminderOpenRequest {
  /** `reminderKey` of the reminder. */
  key: string
  /** 'note' = show the note; 'snooze' = offer the snooze choices; 'alarm' = the full-screen alarm. */
  intent: 'note' | 'snooze' | 'alarm'
}

interface ReminderActions {
  complete: (ref: ReminderRef) => void
  snooze: (ref: ReminderRef, until: number) => void
}

/** Android wants an int id per notification: a stable hash of the reminder key. */
export function notificationIdOf(key: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash & 0x7fffffff) || 1
}

let openListener: ((request: ReminderOpenRequest) => void) | null = null
/** A tap that arrived before the UI subscribed (cold start from the notification). */
let pendingOpen: ReminderOpenRequest | null = null

/** Subscribes the app shell to notification taps; replays one that came in before it existed. */
export function onReminderOpen(listener: (request: ReminderOpenRequest) => void): () => void {
  openListener = listener
  if (pendingOpen) {
    listener(pendingOpen)
    pendingOpen = null
  }
  return () => {
    if (openListener === listener) openListener = null
  }
}

function requestOpen(request: ReminderOpenRequest): void {
  if (openListener) openListener(request)
  else pendingOpen = request
}

/** Notifications allowed, asking Android (once, in context) when it has not been asked yet. */
async function ensurePermission(): Promise<boolean> {
  const { display } = await LocalNotifications.checkPermissions()
  if (display === 'granted') return true
  if (display === 'denied') return false
  return (await LocalNotifications.requestPermissions()).display === 'granted'
}

/** Notifications explicitly refused for the app: the reminder sheet warns about it. */
export async function notificationsDenied(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  return (await LocalNotifications.checkPermissions()).display === 'denied'
}

/** Android 14 can refuse full-screen alarms: the sheet warns when the alarm option is on. */
export async function fullScreenAlarmsDenied(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  return !(await ReminderAlarm.fullScreenAllowed().catch(() => ({ allowed: true }))).allowed
}

export function openFullScreenAlarmSettings(): void {
  void ReminderAlarm.openFullScreenSettings().catch(() => {})
}

/** Stops a ringing alarm once the alarm screen got its answer (the lock screen comes back). */
export function dismissAlarm(key: string): void {
  if (Capacitor.isNativePlatform()) void ReminderAlarm.dismiss({ id: notificationIdOf(key) }).catch(() => {})
}

/** Title and body of a notification: a line names its note in the body; a note shows its text. */
function textsOf(entry: ReminderEntry): { title: string; body: string } {
  const { note, reminder } = entry
  const fallback = reminder.repeat ? describeRepeat(reminder.repeat, reminder.at) : t('reminder.emptyBody')
  if (entry.lineId) return { title: entry.text || t('note.untitled'), body: note.title || t('note.untitled') }
  return { title: note.title || t('note.untitled'), body: note.contentPreview.trim() || fallback }
}

function toNotification(entry: ReminderEntry, at: number): LocalNotificationSchema {
  const { title, body } = textsOf(entry)
  return {
    id: notificationIdOf(entry.key),
    title,
    body: body.slice(0, 120),
    largeBody: body.slice(0, BODY_MAX_CHARS),
    schedule: { at: new Date(at), allowWhileIdle: true },
    channelId: CHANNEL_ID,
    actionTypeId: ACTION_TYPE_ID,
    smallIcon: 'ic_stat_reminder',
    iconColor: '#7C9DFF',
    group: 'reminders',
    extra: { key: entry.key }
  }
}

let registeredLocale: string | null = null
let lastScheduled = ''
let debounce: ReturnType<typeof setTimeout> | null = null

/**
 * Brings Android in line with the notes: one notification per future
 * reminder time, and the native alarm clock for reminders set as alarms.
 */
async function reschedule(notes: Note[]): Promise<void> {
  const now = Date.now()
  const wanted = reminderEntries(notes)
    .map((entry) => ({ entry, at: fireTime(entry.reminder) }))
    .filter((item): item is { entry: ReminderEntry; at: number } => item.at !== undefined && item.at > now)

  // Labels of the buttons follow the UI language.
  const locale = getLocale()
  if (registeredLocale !== locale) {
    registeredLocale = locale
    lastScheduled = ''
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: ACTION_TYPE_ID,
          actions: [
            { id: 'done', title: t('reminder.done') },
            { id: 'snooze', title: t('reminder.snooze10') },
            { id: 'later', title: t('reminder.later') }
          ]
        }
      ]
    })
  }

  const signature = wanted
    .map(({ entry, at }) => `${entry.key}:${at}:${entry.reminder.alarm ? 'a' : 'n'}:${entry.text}:${entry.note.title}:${entry.note.contentPreview.slice(0, 120)}`)
    .join('|')
  if (signature === lastScheduled) return

  const alarms = wanted.filter(({ entry }) => entry.reminder.alarm)
  const plain = wanted.filter(({ entry }) => !entry.reminder.alarm)

  const { notifications: pending } = await LocalNotifications.getPending()
  if (pending.length > 0) await LocalNotifications.cancel({ notifications: pending.map(({ id }) => ({ id })) })
  const allowed = wanted.length > 0 && (await ensurePermission())
  if (allowed && plain.length > 0) {
    await LocalNotifications.schedule({ notifications: plain.map(({ entry, at }) => toNotification(entry, at)) })
  }
  await ReminderAlarm.sync({
    alarms: allowed
      ? alarms.map(({ entry, at }) => ({ id: notificationIdOf(entry.key), key: entry.key, at, ...textsOf(entry) }))
      : []
  })
  // Only once it went through: a failed pass is retried on the next change.
  lastScheduled = signature
}

/**
 * Android side of reminders (notes' and checklist lines'): every future
 * reminder becomes an alarm the system fires even when the app is closed (no
 * catch-up of past ones — the desktop does that). Plain reminders notify:
 * « Fait » and « Reporter 10 min » apply and put the app back away (Android
 * opens it to run them), « Plus tard… » and a tap open it. Alarms ring
 * natively and open the alarm screen. Notes come in through `followNotes` on
 * every change; rescheduling is diffed.
 */
export function startReminderNotifications(actions: ReminderActions): { followNotes: (notes: Note[]) => void } {
  if (!Capacitor.isNativePlatform()) return { followNotes: () => {} }

  void LocalNotifications.createChannel({
    id: CHANNEL_ID,
    name: t('reminder.channel'),
    importance: 4,
    visibility: 1,
    vibration: true
  })

  void LocalNotifications.addListener('localNotificationActionPerformed', ({ actionId, notification }) => {
    const extra = notification.extra as { key?: string; noteId?: string } | undefined
    // `noteId`: a notification scheduled by AeroNotes ≤ 0.8, before line reminders.
    const key = extra?.key ?? extra?.noteId
    if (!key) return
    const ref = refOfKey(key)
    void LocalNotifications.removeDeliveredNotifications({ notifications: [notification] }).catch(() => {})
    if (actionId === 'done' || actionId === 'snooze') {
      if (actionId === 'done') actions.complete(ref)
      else actions.snooze(ref, Date.now() + SNOOZE_MS)
      void App.minimizeApp().catch(() => {})
    } else {
      requestOpen({ key, intent: actionId === 'later' ? 'snooze' : 'note' })
    }
  })

  void ReminderAlarm.addListener('alarm', ({ key }) => requestOpen({ key, intent: 'alarm' }))

  return {
    followNotes: (notes) => {
      if (debounce) clearTimeout(debounce)
      debounce = setTimeout(() => void reschedule(notes).catch((error) => console.warn('[reminders]', error)), RESCHEDULE_DEBOUNCE_MS)
    }
  }
}
