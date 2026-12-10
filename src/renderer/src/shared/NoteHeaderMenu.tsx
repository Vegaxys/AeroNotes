import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Note, NoteColor } from '@shared/types'
import { t } from '@shared/i18n'
import { formatReminder, isDone } from '@shared/reminders'
import { useNotesStore } from '@renderer/state/useNotesStore'
import { MenuItem } from './MenuItem'
import { ReminderPanel } from './ReminderPanel'
import { IconBell, IconChevronDown, IconChevronRight, IconFolder } from '@renderer/icons'

export interface NoteHeaderMenuState {
  x: number
  y: number
  foldersOpen: boolean
  /** The menu has turned into the reminder editor. */
  reminderOpen?: boolean
}

interface NoteHeaderMenuProps {
  note: Note
  menu: NoteHeaderMenuState
  setMenu: (menu: NoteHeaderMenuState | null) => void
  /** 'dock' = card in the dock; 'window' = detached post-it titlebar. */
  surface: 'dock' | 'window'
  onRename: () => void
}

/**
 * Right-click menu of a note header, shared by dock cards and detached
 * windows. Fixed-positioned at the click point, clamped to the viewport
 * (the overlay window's viewport IS the screen; a note window clamps to
 * itself, which is what we want there).
 */
export function NoteHeaderMenu({
  note,
  menu,
  setMenu,
  surface,
  onRename
}: NoteHeaderMenuProps): React.JSX.Element {
  const detachNote = useNotesStore((s) => s.detachNote)
  const redockNote = useNotesStore((s) => s.redockNote)
  const deleteNote = useNotesStore((s) => s.deleteNote)
  const duplicateNote = useNotesStore((s) => s.duplicateNote)
  const createTemplateFromNote = useNotesStore((s) => s.createTemplateFromNote)
  const moveNoteToFolder = useNotesStore((s) => s.moveNoteToFolder)
  const setNoteColor = useNotesStore((s) => s.setNoteColor)
  const setNoteAlwaysOnTop = useNotesStore((s) => s.setNoteAlwaysOnTop)
  const setNotePinned = useNotesStore((s) => s.setNotePinned)
  const exportNoteMarkdown = useNotesStore((s) => s.exportNoteMarkdown)
  const folders = useNotesStore((s) => s.folders)

  const menuRef = useRef<HTMLDivElement>(null)
  const [copiedColor, setCopiedColor] = useState<NoteColor | null>(null)

  useEffect(() => {
    void window.aeronotes.getCopiedNoteColor().then(setCopiedColor)
  }, [])

  // Keep the menu fully inside the viewport — re-measured when the folders
  // sub-list expands it.
  useLayoutEffect(() => {
    if (!menuRef.current) return
    const rect = menuRef.current.getBoundingClientRect()
    const x = Math.max(Math.min(menu.x, window.innerWidth - rect.width - 8), 8)
    const y = Math.max(Math.min(menu.y, window.innerHeight - rect.height - 8), 8)
    if (x !== menu.x || y !== menu.y) {
      setMenu({ ...menu, x, y })
    }
  }, [menu, setMenu])

  useEffect(() => {
    function handlePointerDown(event: PointerEvent): void {
      if (event.target instanceof Element && event.target.closest('.note-context-menu')) return
      setMenu(null)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [setMenu])

  const close = (): void => setMenu(null)
  const otherFolders = folders.filter((folder) => folder.id !== note.folderId)

  const shell =
    'note-context-menu fixed z-50 rounded-[var(--radius-md)] border border-white/15 bg-neutral-900/95 p-1 text-xs text-white/85 shadow-2xl'

  // « Rappel… » turns the menu into the reminder editor, at the same place.
  if (menu.reminderOpen) {
    return (
      <div
        ref={menuRef}
        data-mouse-live=""
        onClick={(e) => e.stopPropagation()}
        // Taller than a menu: it scrolls when the window is short.
        className={`${shell} dock-scroll max-h-[calc(100vh-16px)] overflow-y-auto`}
        style={{ top: menu.y, left: menu.x }}
      >
        <ReminderPanel
          subject={note.title}
          reminder={note.reminder}
          onSave={(reminder) => window.aeronotes.setNoteReminder(note.id, reminder)}
          onClose={close}
        />
      </div>
    )
  }

  return (
    <div
      ref={menuRef}
      data-mouse-live=""
      onClick={(e) => e.stopPropagation()}
      className={`${shell} w-52`}
      style={{ top: menu.y, left: menu.x }}
    >
      <MenuItem
        onClick={() => {
          onRename()
          close()
        }}
      >
        {t('note.rename')}
      </MenuItem>
      <MenuItem
        onClick={() => {
          window.aeronotes.copyNoteColor(note.color)
          close()
        }}
      >
        {t('note.copyColor')}
      </MenuItem>
      {copiedColor && (
        <MenuItem
          onClick={() => {
            setNoteColor(note.id, copiedColor)
            close()
          }}
        >
          {t('note.pasteColor')}
        </MenuItem>
      )}
      <MenuItem
        onClick={() => {
          setNotePinned(note.id, !note.pinned)
          close()
        }}
      >
        {note.pinned ? t('note.unpinFromTop') : t('note.pinToTop')}
      </MenuItem>
      <MenuItem onClick={() => setMenu({ ...menu, reminderOpen: true })}>
        <span className="flex items-center gap-2"><IconBell className="size-4 shrink-0" />{t('reminder.menu')}…</span>
        {note.reminder && !isDone(note.reminder) && <span className="text-white/50">{formatReminder(note.reminder, Date.now())}</span>}
      </MenuItem>
      {surface === 'dock' && (
        <>
          <MenuItem onClick={() => setMenu({ ...menu, foldersOpen: !menu.foldersOpen })}>
            <span>{t('note.moveToFolder')}</span>
            {menu.foldersOpen ? <IconChevronDown className="size-4 shrink-0 text-white/50" /> : <IconChevronRight className="size-4 shrink-0 text-white/50" />}
          </MenuItem>
          {menu.foldersOpen && (
            <div className="ml-2 flex flex-col border-l border-white/10 pl-1">
              {otherFolders.map((folder) => (
                <MenuItem
                  key={folder.id}
                  onClick={() => {
                    moveNoteToFolder(note.id, folder.id)
                    close()
                  }}
                >
                  <span className="flex items-center gap-2"><IconFolder className="size-3.5 shrink-0 text-white/60" />{folder.name}</span>
                </MenuItem>
              ))}
              {otherFolders.length === 0 && <p className="px-2 py-1.5 text-white/40">—</p>}
            </div>
          )}
        </>
      )}
      <MenuItem
        onClick={() => {
          duplicateNote(note.id)
          close()
        }}
      >
        {t('note.duplicate')}
      </MenuItem>
      <MenuItem
        onClick={() => {
          createTemplateFromNote(note)
          close()
        }}
      >
        {t('note.createTemplate')}
      </MenuItem>
      <MenuItem
        onClick={() => {
          exportNoteMarkdown(note.id)
          close()
        }}
      >
        {t('note.exportMarkdown')}
      </MenuItem>
      {surface === 'window' && (
        <MenuItem
          onClick={() => {
            setNoteAlwaysOnTop(note.id, !note.alwaysOnTop)
            close()
          }}
        >
          {note.alwaysOnTop ? t('note.unpin') : t('note.pin')}
        </MenuItem>
      )}
      {note.isDetached ? (
        <MenuItem
          onClick={() => {
            redockNote(note.id)
            close()
          }}
        >
          {t('note.closeNote')}
        </MenuItem>
      ) : (
        <MenuItem
          onClick={() => {
            detachNote(note.id)
            close()
          }}
        >
          {t('note.openNote')}
        </MenuItem>
      )}
      <div className="my-1 h-px bg-white/10" />
      <MenuItem
        danger
        onClick={() => {
          deleteNote(note.id)
          close()
        }}
      >
        {t('note.delete')}
      </MenuItem>
    </div>
  )
}
