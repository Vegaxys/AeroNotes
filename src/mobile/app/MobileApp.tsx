import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Note } from '@shared/types'
import { t } from '@shared/i18n'
import { findEntry, refOfKey, type ReminderList } from '@shared/reminders'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { useNotesStore } from '@renderer/state/useNotesStore'
import { useSettingsStore } from '@renderer/state/useSettingsStore'
import { BottomBar, type Page } from './BottomBar'
import { FoldersPage } from './FoldersPage'
import { NoteActionsSheet } from './NoteActionsSheet'
import { NoteScreen } from './NoteScreen'
import { NotesPage } from './NotesPage'
import { ReminderSheet } from './ReminderSheet'
import { RemindersScreen, SnoozeSheet } from './RemindersScreen'
import { AlarmScreen } from './AlarmScreen'
import { onReminderOpen } from '../platform/reminderNotifications'
import { onNewNoteShortcut } from '../platform/appShortcuts'
import { watchForUpdates } from '../platform/appUpdate'
import { discardIfBlank } from '../platform/mobileBridge'
import { SettingsPage } from './SettingsPage'
import { TrashScreen } from './TrashScreen'
import { UpdateSheet } from './UpdateSheet'
import { zoomNote } from './viewTransition'

const PAGES: Page[] = ['folders', 'notes', 'settings']

/** Page change from a button: short and decelerating, like a fling (native smooth scroll takes ~0.5 s). */
const PAGE_SLIDE_MS = 150
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3

function slidePager(pager: HTMLElement, targetLeft: number): void {
  const start = pager.scrollLeft
  if (start === targetLeft) return
  const startedAt = performance.now()
  // Snapping would pull each intermediate frame back to a page edge.
  pager.style.scrollSnapType = 'none'
  const step = (now: number): void => {
    const progress = Math.min(1, (now - startedAt) / PAGE_SLIDE_MS)
    pager.scrollLeft = start + (targetLeft - start) * easeOutCubic(progress)
    if (progress < 1) requestAnimationFrame(step)
    else pager.style.scrollSnapType = ''
  }
  requestAnimationFrame(step)
}

/** Keyed on the language: t() is resolved at render time, a remount repaints every label. */
export function MobileApp(): React.JSX.Element {
  const locale = useSettingsStore((s) => s.locale)
  return <AppShell key={locale} />
}

/**
 * Three pages side by side — folders | notes | settings — swiped on their
 * content (never from the screen edge, which belongs to Android's back
 * gesture), plus what opens over them: a note, its actions, the trash.
 */
function AppShell(): React.JSX.Element {
  const notes = useNotesStore((s) => s.notes)
  const folders = useNotesStore((s) => s.folders)
  const foldersLoaded = useNotesStore((s) => s.foldersLoaded)
  const currentFolderId = useNotesStore((s) => s.currentFolderId)
  const enterFolder = useNotesStore((s) => s.enterFolder)
  const remoteRevisions = useNotesStore((s) => s.remoteRevisions)
  const pagerRef = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState<Page>('notes')
  /** `created`: made by the + of this visit, so leaving it blank discards it. */
  const [openNote, setOpenNote] = useState<{ id: string; editing: boolean; created?: boolean } | null>(null)
  const [actionsFor, setActionsFor] = useState<string | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)
  const [remindersList, setRemindersList] = useState<ReminderList | null>(null)
  const [reminderFor, setReminderFor] = useState<string | null>(null)
  /** `reminderKey` of the reminder whose snooze choices are open. */
  const [snoozeFor, setSnoozeFor] = useState<string | null>(null)
  /** `reminderKey` of the alarm ringing on screen. */
  const [alarmFor, setAlarmFor] = useState<string | null>(null)
  const [updateOpen, setUpdateOpen] = useState(false)
  /** The app icon's « New note » shortcut was used; served once the folders are known. */
  const [newNoteRequested, setNewNoteRequested] = useState(false)

  const note = openNote ? notes.find((n) => n.id === openNote.id) : undefined
  const actionsNote = actionsFor ? notes.find((n) => n.id === actionsFor) : undefined
  const reminderNote = reminderFor ? notes.find((n) => n.id === reminderFor) : undefined
  const snoozeEntry = snoozeFor ? findEntry(notes, refOfKey(snoozeFor)) : undefined

  // A reminder notification was tapped (or « Plus tard… » chosen), or an
  // alarm opened the app: show the note, the snooze choices, or the alarm.
  useEffect(
    () =>
      onReminderOpen(({ key, intent }) => {
        if (intent === 'snooze') setSnoozeFor(key)
        else if (intent === 'alarm') setAlarmFor(key)
        else setOpenNote({ id: refOfKey(key).noteId, editing: false })
      }),
    []
  )
  useEffect(watchForUpdates, [])
  const closeAlarm = useCallback(() => setAlarmFor(null), [])

  // The phone always shows a folder: the last one opened, else the first.
  useEffect(() => {
    if (folders.length > 0 && !folders.some((f) => f.id === currentFolderId)) enterFolder(folders[0].id)
  }, [folders, currentFolderId, enterFolder])

  // The open note was trashed or deleted (here or by a sync): close it.
  useEffect(() => {
    if (openNote && !note) setOpenNote(null)
  }, [openNote, note])

  const goToPage = useCallback((target: Page) => {
    const pager = pagerRef.current
    if (pager) slidePager(pager, PAGES.indexOf(target) * pager.clientWidth)
  }, [])

  useLayoutEffect(() => {
    const pager = pagerRef.current
    if (pager) pager.scrollLeft = pager.clientWidth
  }, [])

  const openExisting = (target: Note): void => zoomNote(target.id, 'open', () => setOpenNote({ id: target.id, editing: false }))
  const closeNote = useCallback(() => {
    if (!openNote) return
    // Only a note made here: a blank one synced from the PC was kept there on purpose.
    if (openNote.created) void discardIfBlank(openNote.id)
    zoomNote(openNote.id, 'close', () => setOpenNote(null))
  }, [openNote])

  // In the current folder, else the first one (a cold-start shortcut can run
  // before the effect above has entered it), else in a new one.
  const createNote = useCallback(async (): Promise<void> => {
    let folderId = currentFolderId ?? folders[0]?.id
    if (!folderId) folderId = (await window.aeronotes.addFolder(t('folder.defaultName'))).id
    if (folderId !== currentFolderId) enterFolder(folderId)
    const created = await window.aeronotes.addNote(folderId)
    goToPage('notes')
    setOpenNote({ id: created.id, editing: true, created: true })
  }, [currentFolderId, folders, enterFolder, goToPage])

  useEffect(() => onNewNoteShortcut(() => setNewNoteRequested(true)), [])
  // Not before the folders are loaded: an empty list would mean « create a folder ».
  useEffect(() => {
    if (!newNoteRequested || !foldersLoaded) return
    setNewNoteRequested(false)
    void createNote()
  }, [newNoteRequested, foldersLoaded, createNote])

  // Android back: closes what is on top, one layer at a time; leaves the app last.
  const backState = useRef({ openNote, actionsFor, trashOpen, page, remindersList, reminderFor, snoozeFor, alarmFor, updateOpen })
  backState.current = { openNote, actionsFor, trashOpen, page, remindersList, reminderFor, snoozeFor, alarmFor, updateOpen }
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const handle = App.addListener('backButton', () => {
      const state = backState.current
      // A ringing alarm waits for its answer: back must not silence it unseen.
      if (state.alarmFor) return
      if (state.updateOpen) setUpdateOpen(false)
      else if (state.reminderFor) setReminderFor(null)
      else if (state.snoozeFor) setSnoozeFor(null)
      else if (state.actionsFor) setActionsFor(null)
      else if (state.openNote?.editing) setOpenNote({ ...state.openNote, editing: false })
      else if (state.openNote) closeNote()
      else if (state.remindersList) setRemindersList(null)
      else if (state.trashOpen) setTrashOpen(false)
      else if (state.page !== 'notes') goToPage('notes')
      else void App.exitApp()
    })
    return () => void handle.then((h) => h.remove())
  }, [closeNote, goToPage])

  return (
    <div className="safe-top relative h-full">
      <div
        ref={pagerRef}
        onScroll={(event) => {
          const pager = event.currentTarget
          setPage(PAGES[Math.round(pager.scrollLeft / pager.clientWidth)] ?? 'notes')
        }}
        className="no-scrollbar flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden"
      >
        <section className="pager-page h-full w-full shrink-0 snap-start">
          <FoldersPage
            onFolderChosen={() => goToPage('notes')}
            onOpenTrash={() => setTrashOpen(true)}
            onOpenReminders={setRemindersList}
          />
        </section>
        <section className="pager-page h-full w-full shrink-0 snap-start">
          <NotesPage
            onOpenNote={openExisting}
            onNoteActions={(target) => setActionsFor(target.id)}
            onShowFolders={() => goToPage('folders')}
            onShowToday={() => setRemindersList('today')}
            onShowUpdate={() => setUpdateOpen(true)}
          />
        </section>
        <section className="pager-page h-full w-full shrink-0 snap-start">
          <SettingsPage onShowUpdate={() => setUpdateOpen(true)} />
        </section>
      </div>
      <BottomBar page={page} onPage={goToPage} onNewNote={() => void createNote()} />

      {trashOpen && <TrashScreen onClose={() => setTrashOpen(false)} />}
      {remindersList && (
        <RemindersScreen
          list={remindersList}
          onClose={() => setRemindersList(null)}
          onOpenNote={(target) => setOpenNote({ id: target.id, editing: false })}
        />
      )}
      {note && openNote && (
        <NoteScreen
          key={`${note.id}:${remoteRevisions[note.id] ?? 0}`}
          note={note}
          editing={openNote.editing}
          onEditingChange={(editing) => setOpenNote({ ...openNote, editing })}
          onClose={closeNote}
          onActions={() => setActionsFor(note.id)}
        />
      )}
      {actionsNote && (
        <NoteActionsSheet
          note={actionsNote}
          onClose={() => setActionsFor(null)}
          onTrashed={() => {
            if (openNote?.id === actionsNote.id) setOpenNote(null)
          }}
          onReminder={() => {
            setActionsFor(null)
            setReminderFor(actionsNote.id)
          }}
        />
      )}
      {reminderNote && (
        <ReminderSheet
          subject={reminderNote.title}
          reminder={reminderNote.reminder}
          onSave={(reminder) => window.aeronotes.setNoteReminder(reminderNote.id, reminder)}
          onClose={() => setReminderFor(null)}
        />
      )}
      {updateOpen && <UpdateSheet onClose={() => setUpdateOpen(false)} />}
      {snoozeEntry && <SnoozeSheet entry={snoozeEntry} onClose={() => setSnoozeFor(null)} />}
      {alarmFor && (
        <AlarmScreen alarmKey={alarmFor} onClose={closeAlarm} onOpenNote={(id) => setOpenNote({ id, editing: false })} />
      )}
    </div>
  )
}
