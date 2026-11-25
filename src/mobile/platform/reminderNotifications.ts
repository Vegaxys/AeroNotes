import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications'
import { getLocale, t } from '@shared/i18n'
import { describeRepeat, fireTime } from '@shared/reminders'
import type { Note } from '@shared/types'

const CHANNEL_ID = 'reminders'
const ACTION_TYPE_ID = 'reminder'
/** Notes change on every keystroke; the alarm set only needs to follow at rest. */
const RESCHEDULE_DEBOUNCE_MS = 1_000
const SNOOZE_MS = 10 * 60_000
const BODY_MAX_CHARS = 300

/** What the app shell does when a notification is tapped or « Plus tard… » is chosen. */
export interface ReminderOpenRequest {
  noteId: string
  /** 'note' = show the note; 'snooze' = offer the snooze choices. */
  intent: 'note' | 'snooze'
}

interface ReminderActions {
  complete: (noteId: string) => void
  snooze: (noteId: string, until: number) => void
}

/** Android wants an int id per notification: a stable hash of the note id. */
function notificationIdOf(noteId: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < noteId.length; i++) {
    hash ^= noteId.charCodeAt(i)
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

function toNotification(note: Note, at: number): LocalNotificationSchema {
  const reminder = note.reminder!
  const body = note.contentPreview.trim() || (reminder.repeat ? describeRepeat(reminder.repeat, reminder.at) : t('reminder.emptyBody'))
  return {
    id: notificationIdOf(note.id),
    title: note.title || t('note.untitled'),
    body: body.slice(0, 120),
    largeBody: body.slice(0, BODY_MAX_CHARS),
    schedule: { at: new Date(at), allowWhileIdle: true },
    channelId: CHANNEL_ID,
    actionTypeId: ACTION_TYPE_ID,
    smallIcon: 'ic_stat_reminder',
    iconColor: '#7C9DFF',
    group: 'reminders',
    extra: { noteId: note.id }
  }
}

let registeredLocale: string | null = null
let lastScheduled = ''
let debounce: ReturnType<typeof setTimeout> | null = null

/** Brings Android's alarms in line with the notes: one notification per future reminder time. */
async function reschedule(notes: Note[]): Promise<void> {
  const now = Date.now()
  const wanted = notes
    .filter((note) => !note.deletedAt && note.reminder)
    .map((note) => ({ note, at: fireTime(note.reminder!) }))
    .filter((entry): entry is { note: Note; at: number } => entry.at !== undefined && entry.at > now)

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

  const signature = wanted.map(({ note, at }) => `${note.id}:${at}:${note.title}:${note.contentPreview.slice(0, 120)}`).join('|')
  if (signature === lastScheduled) return

  const { notifications: pending } = await LocalNotifications.getPending()
  if (pending.length > 0) await LocalNotifications.cancel({ notifications: pending.map(({ id }) => ({ id })) })
  if (wanted.length > 0 && (await ensurePermission())) {
    await LocalNotifications.schedule({ notifications: wanted.map(({ note, at }) => toNotification(note, at)) })
  }
  // Only once it went through: a failed pass is retried on the next change.
  lastScheduled = signature
}

/**
 * Android side of reminders: every future reminder becomes an alarm the system
 * fires even when the app is closed (no catch-up of past ones — the desktop
 * does that). Actions: « Fait » and « Reporter 10 min » apply and put the app
 * back away (Android opens it to run them), « Plus tard… » and a tap open it.
 * Notes come in through `followNotes` on every change; rescheduling is diffed.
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
    const noteId = (notification.extra as { noteId?: string } | undefined)?.noteId
    if (!noteId) return
    void LocalNotifications.removeDeliveredNotifications({ notifications: [notification] }).catch(() => {})
    if (actionId === 'done' || actionId === 'snooze') {
      if (actionId === 'done') actions.complete(noteId)
      else actions.snooze(noteId, Date.now() + SNOOZE_MS)
      void App.minimizeApp().catch(() => {})
    } else {
      requestOpen({ noteId, intent: actionId === 'later' ? 'snooze' : 'note' })
    }
  })

  return {
    followNotes: (notes) => {
      if (debounce) clearTimeout(debounce)
      debounce = setTimeout(() => void reschedule(notes).catch((error) => console.warn('[reminders]', error)), RESCHEDULE_DEBOUNCE_MS)
    }
  }
}
