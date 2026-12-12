import type { JSONContent } from '@tiptap/core'
import type { LocalePreference } from './i18n'

export interface NoteColor {
  type: 'solid' | 'gradient'
  value: string | [string, string]
  angle?: number
}

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface Folder {
  id: string
  name: string
  createdAt: number
  /** Last rename timestamp — drives last-writer-wins during cloud sync. */
  updatedAt: number
}

export interface Note {
  id: string
  title: string
  content: JSONContent
  /** Plain-text extract of `content`, kept in sync for cheap dock-preview rendering and search. */
  contentPreview: string
  color: NoteColor
  folderId: string
  /** Position within its folder's dock list. */
  dockIndex: number
  isDetached: boolean
  windowBounds?: WindowBounds
  alwaysOnTop?: boolean
  /**
   * In the trash since this timestamp — hidden from every list, restorable,
   * and purged for good (real delete + tombstone) after 30 days. Synced like
   * any other field, so a deletion propagates before the purge does.
   */
  deletedAt?: number
  /** Floats to the top of the dock list whatever the sort mode. */
  pinned?: boolean
  /** The note's reminder; rules and helpers live in `@shared/reminders`. */
  reminder?: Reminder
  /**
   * @deprecated Reminder time written by AeroNotes ≤ 0.7. Read once and turned
   * into `reminder` (see `normalizeLegacyReminder`), never written any more.
   */
  dueAt?: number
  /** @deprecated Notified marker of AeroNotes ≤ 0.7, paired with `dueAt`. */
  remindedAt?: number
  createdAt: number
  updatedAt: number
}

/** How a reminder comes back once done. */
export interface RepeatRule {
  freq: 'day' | 'week' | 'month' | 'year'
  /** Every N days / weeks / months / years (≥ 1). */
  interval: number
  /** Weekly rules only: the days it falls on, 0 = Sunday … 6 = Saturday. Absent = the day of `at`. */
  weekdays?: number[]
  /** Last day an occurrence may fall on (local midnight, inclusive). Absent = forever. */
  until?: number
}

/**
 * A reminder attached to a note. Synced as part of the note, so every field
 * change bumps the note's `updatedAt` (last writer wins across machines).
 */
export interface Reminder {
  /** Current occurrence (epoch ms). For an all-day reminder, local midnight of its day. */
  at: number
  /** Date without a time: notified at `ALL_DAY_NOTIFY_HOUR`, late only once the day is over. */
  allDay?: boolean
  repeat?: RepeatRule
  /** Notify this many minutes before `at`. */
  leadMinutes?: number
  /** Snoozed: notify again at this time instead (the occurrence `at` itself is unchanged). */
  snoozedUntil?: number
  /**
   * When the desktop notified the current occurrence (or its snooze). Cleared by
   * every change of time, so a reminder rings once across PCs, not once per PC.
   */
  notifiedAt?: number
  /** Completed at. A repeating reminder never keeps it: completing moves `at` to the next occurrence. */
  doneAt?: number
  /**
   * Rings as an alarm: a sound that repeats until answered, over everything
   * (full screen on the phone, a centred window on the PC), instead of a quiet
   * notification. Silenced after 5 min, leaving the plain notification.
   */
  alarm?: boolean
}

/**
 * A reminder on one checklist line: the `reminder` attribute of a `taskItem`
 * node in the note's content. It syncs with the content, and the line's box
 * follows it (ticked once done).
 */
export interface LineReminder extends Reminder {
  /** Identifies the line's reminder inside its note; a fresh one each time a reminder is set. */
  id: string
}

/** Sounds of the desktop alarm, synthesized by the alarm window (no audio files). */
export type AlarmSound = 'chime' | 'beeps' | 'soft'

/** Dock list ordering. 'manual' = the user's own drag order (`dockIndex`). */
export type NoteSortMode = 'manual' | 'created' | 'updated' | 'name'

/** A user-created note template (built-ins live in code, never persisted). */
export interface Template {
  id: string
  name: string
  content: JSONContent
  createdAt: number
  updatedAt: number
}

/** A note as synced to the cloud — per-machine runtime state stripped. */
export type SyncedNote = Omit<Note, 'isDetached' | 'windowBounds' | 'alwaysOnTop'>

/** Deletion markers, so a note deleted on one machine doesn't resurrect from another. */
export interface SyncTombstones {
  notes: Record<string, number>
  folders: Record<string, number>
  templates: Record<string, number>
}

/** The single JSON document stored in the Drive appDataFolder. */
export interface SyncDocument {
  schemaVersion: 1
  notes: Record<string, SyncedNote>
  folders: Record<string, Folder>
  /** Absent in docs uploaded before 0.4 — normalize to {} on download. */
  templates?: Record<string, Template>
  tombstones: SyncTombstones
}

export interface SyncStatus {
  state: 'unconfigured' | 'signed-out' | 'idle' | 'syncing' | 'error'
  email?: string
  lastSyncAt?: number
  error?: string
  /**
   * Notes are read-only until a sync started after launch (or wake from sleep)
   * has finished. Editing a stale copy first would bump its `updatedAt` and
   * let it win the merge over newer changes made on another machine.
   */
  editingLocked?: boolean
}

/** A block being dragged from one note toward another (cross-window transfer). */
export interface BlockTransferPayload {
  sourceNoteId: string
  sourcePos: number
  sourceSize: number
  /** ProseMirror node JSON — every note window shares the same schema. */
  content: JSONContent
}

export type DockSide = 'left' | 'right'

/** A connected monitor, as offered in the settings display picker. */
export interface DisplayInfo {
  id: number
  /** 1-based index for a human-friendly "Screen N" label. */
  index: number
  isPrimary: boolean
}

export interface AppSettings {
  dockSide: DockSide
  dockCollapsed: boolean
  dockExpandedWidth: number
  displayId?: number
  /**
   * Stable descriptor of the chosen display, used to re-find it after a reboot.
   * Electron regenerates `Display.id` each session on Windows, so the id alone
   * can't survive a restart; the label + geometry can.
   */
  displayTarget?: {
    label: string
    bounds: { x: number; y: number; width: number; height: number }
  }
  launchAtStartup?: boolean
  /** Folder the dock had open on last quit; restored at launch. null = folder list. */
  lastOpenFolderId?: string | null
  /** false = dock cards are collapsed to title + 3 preview lines, not editable. */
  notesExpanded?: boolean
  /** UI language: an explicit locale, or 'system' to follow the OS. */
  locale?: LocalePreference
  /** Electron accelerator toggling the dock (default CommandOrControl+Shift+N). */
  toggleShortcut?: string
  /** Electron accelerator opening the quick capture (default CommandOrControl+Shift+Space). */
  quickCaptureShortcut?: string
  /** Built-in template ids hidden from the carousel (local preference). */
  disabledBuiltinTemplates?: string[]
  /** Dock list ordering; reset to 'manual' as soon as a note is dragged. */
  sortMode?: NoteSortMode
  /** Taskbar-style auto-hide: the dock retracts until the cursor reaches its edge. */
  dockAutoHide?: boolean
  /** Checklist progress bar on dock cards. Absent = on (the pre-setting behaviour). */
  showTaskProgress?: boolean
  /** Sound of reminders set as alarms. Absent = 'chime'. */
  alarmSound?: AlarmSound
  /** Colour (#rrggbb) of the dock's collapse handle. Absent = DEFAULT_DOCK_HANDLE_COLOR (colorPalette). */
  dockHandleColor?: string
}
