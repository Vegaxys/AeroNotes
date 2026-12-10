import { useEffect, useState, type CSSProperties } from 'react'
import type { Note, NoteColor } from '@shared/types'
import { noteColorToCss } from '@shared/colorPalette'
import { t } from '@shared/i18n'
import { formatReminder, isDone, isOverdue, pendingCount } from '@shared/reminders'
import { ColorPicker } from './ColorPicker'
import { NoteHeaderMenu, type NoteHeaderMenuState } from './NoteHeaderMenu'
import { ReminderPanel } from './ReminderPanel'
import { IconBell, IconClose, IconPin, IconRepeat, IconTrash } from '@renderer/icons'
import { IS_MAC, MOD_KEY_LABEL } from './platform'

/** `WebkitAppRegion` drives native window dragging in Electron but isn't in DOM's CSSProperties. */
const dragRegion = { WebkitAppRegion: 'drag' } as unknown as CSSProperties
const noDragRegion = { WebkitAppRegion: 'no-drag' } as unknown as CSSProperties

/** The title and the buttons of the titlebar, which never drag the window. */
const isOnControl = (target: EventTarget): boolean => target instanceof Element && target.closest('[data-no-drag]') !== null

/** Fades out whatever reaches the right edge of the title slot (only a title too long to fit). */
const titleFade: CSSProperties = {
  maskImage: 'linear-gradient(to right, black calc(100% - 24px), transparent)'
}

interface NoteFrameProps {
  title: string
  color: NoteColor
  isPinned: boolean
  onTogglePin: () => void
  onRedock: () => void
  onDelete: () => void
  onColorChange: (color: NoteColor) => void
  onTitleChange: (title: string) => void
  /** Enter pressed in the title: the host puts the caret in the note body. */
  onTitleSubmit?: () => void
  /** When provided, right-clicking the titlebar opens the shared note context menu. */
  note?: Note
  children: React.ReactNode
}

function EditableTitle({
  title,
  isEditing,
  onStartEdit,
  onStopEdit,
  onSubmit,
  onTitleChange
}: {
  title: string
  isEditing: boolean
  onStartEdit: () => void
  onStopEdit: () => void
  /** Enter was pressed: the title is done, the caret should move on to the body. */
  onSubmit: () => void
  onTitleChange: (title: string) => void
}): React.JSX.Element {
  if (isEditing) {
    return (
      <input
        autoFocus
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        onBlur={onStopEdit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return // Enter confirms an IME composition, not the title
          if (e.key === 'Escape') e.currentTarget.blur()
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
            onSubmit()
          }
        }}
        placeholder={t('note.untitled')}
        spellCheck={false}
        size={Math.max(title.length, 6)}
        style={noDragRegion}
        data-no-drag=""
        className="max-w-full bg-transparent text-sm font-semibold text-black/80 outline-none placeholder:text-black/40"
      />
    )
  }

  // Only the word itself is clickable/editable and non-draggable; the rest of
  // the titlebar (including the space right of a short title) stays part of
  // the window's drag region.
  return (
    <span
      onClick={onStartEdit}
      style={noDragRegion}
      data-no-drag=""
      className="cursor-text text-sm font-semibold text-black/80"
    >
      {title || t('note.untitled')}
    </span>
  )
}

export function NoteFrame({
  title,
  color,
  isPinned,
  onTogglePin,
  onRedock,
  onDelete,
  onColorChange,
  onTitleChange,
  onTitleSubmit,
  note,
  children
}: NoteFrameProps): React.JSX.Element {
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [menu, setMenu] = useState<NoteHeaderMenuState | null>(null)
  const [reminderOpen, setReminderOpen] = useState(false)

  // The titlebar is a drag region, so DOM mouse events never reach it —
  // right-clicks are caught natively by the main process and relayed here.
  const hasNote = Boolean(note)
  useEffect(() => {
    if (!hasNote) return
    return window.aeronotes.onNoteHeaderContextMenu((x, y) =>
      setMenu({ x, y, foldersOpen: false })
    )
  }, [hasNote])

  useEffect(() => {
    if (!hasNote) return
    return window.aeronotes.onNoteOpenReminder(() => setReminderOpen((open) => !open))
  }, [hasNote])

  // The reminder popover closes on any click outside it (its own ⏰ toggles it).
  useEffect(() => {
    if (!reminderOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest('.reminder-popover, .reminder-toggle')) return
      setReminderOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [reminderOpen])

  /**
   * macOS titlebar: dragged from here rather than by a CSS drag region, which
   * would swallow the double-click and the right-click as it does on Windows,
   * where the main process catches them natively (see windowDragHandlers).
   */
  const macTitlebar: React.HTMLAttributes<HTMLDivElement> = {
    onPointerDown: (event) => {
      if (event.button !== 0 || isOnControl(event.target)) return
      event.preventDefault() // no text selection starting under the drag
      event.currentTarget.setPointerCapture(event.pointerId)
      window.aeronotes.startWindowDrag()
    },
    onPointerMove: (event) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) window.aeronotes.moveWindowDrag()
    },
    onPointerUp: () => window.aeronotes.endWindowDrag(),
    onLostPointerCapture: () => window.aeronotes.endWindowDrag(),
    onDoubleClick: (event) => {
      if (note && !isOnControl(event.target)) window.aeronotes.toggleNoteCollapse(note.id)
    },
    onContextMenu: (event) => {
      if (!note || isOnControl(event.target)) return
      event.preventDefault()
      setMenu({ x: event.clientX, y: event.clientY, foldersOpen: false })
    }
  }

  const pending = note?.reminder && !isDone(note.reminder) ? note.reminder : undefined
  // Reminders of the checklist lines, counted here so one at the bottom of a long note is not forgotten.
  const lineCount = note ? pendingCount(note) - (pending ? 1 : 0) : 0

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden rounded-[var(--radius-lg)] shadow-2xl"
      style={{ background: noteColorToCss(color) }}
    >
      <div
        className="flex shrink-0 items-center gap-2 border-b border-black/10 px-3 py-2"
        {...(IS_MAC ? macTitlebar : { style: dragRegion })}
      >
        {/* Takes the free width and clips a long title there, fading it out just
            before the buttons so they never move. Not a no-drag zone itself: the
            space right of a short title still drags the window. */}
        <div
          className="min-w-0 flex-1 overflow-hidden whitespace-nowrap"
          style={titleFade}
        >
          <EditableTitle
            title={title}
            isEditing={isEditingTitle}
            onStartEdit={() => setIsEditingTitle(true)}
            onStopEdit={() => setIsEditingTitle(false)}
            onSubmit={() => onTitleSubmit?.()}
            onTitleChange={onTitleChange}
          />
        </div>
        <div className="flex shrink-0 items-center gap-1" style={noDragRegion} data-no-drag="">
          {note && (
            <button
              onClick={() => setReminderOpen((open) => !open)}
              className={`reminder-toggle flex h-6 items-center gap-1 rounded-full px-1.5 text-xs hover:bg-black/10 ${
                reminderOpen ? 'bg-black/10' : ''
              } ${pending ? 'text-black/80' : 'text-black/40'}`}
              aria-label={t('reminder.menuShortcut', { mod: MOD_KEY_LABEL })}
              title={t('reminder.menuShortcut', { mod: MOD_KEY_LABEL })}
            >
              <IconBell className="size-3.5 shrink-0" />
              {pending && (
                <span className={`flex items-center gap-0.5 text-[10px] font-medium ${isOverdue(pending, Date.now()) ? 'text-red-800' : ''}`}>
                  {formatReminder(pending, Date.now())}
                  {pending.repeat && <IconRepeat className="size-3 shrink-0" />}
                </span>
              )}
              {lineCount > 0 && (
                <span className="text-[10px] font-medium text-black/60" title={t(lineCount === 1 ? 'reminders.count.one' : 'reminders.count.many', { count: lineCount })}>
                  {pending ? `+${lineCount}` : t(lineCount === 1 ? 'reminders.count.one' : 'reminders.count.many', { count: lineCount })}
                </span>
              )}
            </button>
          )}
          <ColorPicker value={color} onChange={onColorChange} />
          <button
            onClick={onTogglePin}
            className={`flex h-6 w-6 items-center justify-center rounded-full text-xs hover:bg-black/10 ${
              isPinned ? 'text-black/90' : 'text-black/40'
            }`}
            aria-label={isPinned ? t('note.unpin') : t('note.pin')}
            title={isPinned ? t('note.unpin') : t('note.pin')}
          >
            <IconPin className="size-3.5" />
          </button>
          <button
            onClick={onDelete}
            className="flex h-6 w-6 items-center justify-center rounded-full text-xs text-black/40 hover:bg-black/10 hover:text-red-700"
            aria-label={t('note.delete')}
            title={t('note.delete')}
          >
            <IconTrash className="size-3.5" />
          </button>
          <button
            onClick={onRedock}
            className="flex h-6 w-6 items-center justify-center rounded-full text-sm text-black/50 hover:bg-black/10"
            aria-label={t('note.redock')}
            title={t('note.redock')}
          >
            <IconClose className="size-3.5" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-hidden">{children}</div>
      {note && reminderOpen && (
        <div className="reminder-popover dock-scroll fixed top-10 right-2 z-50 max-h-[calc(100vh-48px)] max-w-[calc(100vw-16px)] overflow-y-auto rounded-[var(--radius-lg)] border border-white/15 bg-neutral-900/95 p-1 shadow-2xl">
          <ReminderPanel
            subject={note.title}
            reminder={note.reminder}
            onSave={(reminder) => window.aeronotes.setNoteReminder(note.id, reminder)}
            onClose={() => setReminderOpen(false)}
          />
        </div>
      )}
      {note && menu && (
        <NoteHeaderMenu
          note={note}
          menu={menu}
          setMenu={setMenu}
          surface="window"
          onRename={() => setIsEditingTitle(true)}
        />
      )}
    </div>
  )
}
