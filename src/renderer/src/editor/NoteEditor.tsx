import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { JSONContent } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { t } from '@shared/i18n'
import { createNoteEditorExtensions } from './extensions'
import {
  LINE_REMINDER_EVENT,
  applyLineReminder,
  lineAt,
  setLineReminderAt,
  type LineReminderEventDetail
} from './extensions/lineReminder'
import { ReminderPanel } from '../shared/ReminderPanel'
import { BubbleToolbar } from './BubbleToolbar'
import { LinkHoverCard } from './LinkHoverCard'
import { FindBar } from './FindBar'
import { TableControls } from './TableControls'
import { BlockDragHandle } from './BlockDragHandle'
import { TemplateCarousel } from './TemplateCarousel'
import { HIGHLIGHT_COLORS } from './highlightColors'
import { imagePasteDropProps } from './imagePasteDrop'
import { listPasteProps } from './listPaste'
import { IconClose } from '@renderer/icons'
import { isModKey } from '../shared/platform'
import '../styles/editor.css'

interface NoteEditorProps {
  noteId: string
  content?: JSONContent
  onChange?: (content: JSONContent) => void
  /**
   * Dock-card mode: grows with content up to a max height then scrolls, and
   * drops the block drag handle + table controls (block reordering and
   * cross-window transfer stay a detached-post-it feature).
   */
  compact?: boolean
  /** Show the template pills while the note is empty. */
  showTemplates?: boolean
  /** Put the caret in the note as soon as it mounts (freshly created note). */
  autofocus?: boolean
  /**
   * Bump it to put the caret at the start of the note (Enter in the title).
   * The value the editor mounts with is ignored, so a remount never steals focus.
   */
  focusRequest?: number
  /** Quick-capture window: the template pills gain a "Clipboard" entry. */
  quickCapture?: boolean
}

/** Rough width of the highlight popup, to clamp it inside the container. */
const HIGHLIGHT_MENU_WIDTH_PX = 180
/** Width of the reminder popover of a checklist line (the 320 px panel plus padding and border). */
const LINE_PANEL_WIDTH_PX = 334
/** Below this much room under the line, its reminder popover opens above it. */
const LINE_PANEL_MIN_ROOM_PX = 400

/** Where the reminder popover of a line sits: under the chip, or above it near the bottom. */
interface LinePanelState {
  pos: number
  left: number
  top?: number
  bottom?: number
  maxHeight: number
}

export function NoteEditor({
  noteId,
  content,
  onChange,
  compact,
  showTemplates,
  autofocus,
  focusRequest,
  quickCapture
}: NoteEditorProps): React.JSX.Element | null {
  const containerRef = useRef<HTMLDivElement>(null)
  const handledFocusRequest = useRef(focusRequest)
  const [highlightMenu, setHighlightMenu] = useState<{ top: number; left: number } | null>(null)
  const [isEmpty, setIsEmpty] = useState(false)
  // Ctrl+F. The token re-focuses the input when the bar is already open.
  const [find, setFind] = useState<{ focusToken: number } | null>(null)
  const [linePanel, setLinePanel] = useState<LinePanelState | null>(null)

  const editor = useEditor({
    immediatelyRender: true,
    autofocus: autofocus ? 'end' : false,
    extensions: createNoteEditorExtensions({
      noteId,
      onHighlightClick: (event) => {
        const container = containerRef.current
        if (!container) return
        const box = container.getBoundingClientRect()
        setHighlightMenu({
          top: event.clientY - box.top + container.scrollTop + 10,
          left: Math.min(
            event.clientX - box.left + container.scrollLeft,
            container.clientWidth - HIGHLIGHT_MENU_WIDTH_PX
          )
        })
      }
    }),
    content,
    editorProps: {
      ...imagePasteDropProps,
      ...listPasteProps,
      // No correction UI is wired up, so the spellcheck squiggly underline is just noise.
      attributes: { spellcheck: 'false' }
    },
    onCreate: ({ editor }) => setIsEmpty(editor.isEmpty),
    onUpdate: ({ editor }) => {
      setIsEmpty(editor.isEmpty)
      onChange?.(editor.getJSON())
    }
  })

  useEffect(() => {
    if (!editor || focusRequest === handledFocusRequest.current) return
    handledFocusRequest.current = focusRequest
    editor.commands.focus('start')
  }, [editor, focusRequest])

  const openFind = (): void =>
    setFind((current) => ({ focusToken: (current?.focusToken ?? 0) + 1 }))

  // A line's chip (or hover button) asks for its reminder editor.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const onOpen = (event: Event): void => {
      const { pos, rect } = (event as CustomEvent<LineReminderEventDetail>).detail
      const left = Math.max(8, Math.min(rect.right - LINE_PANEL_WIDTH_PX, window.innerWidth - LINE_PANEL_WIDTH_PX - 8))
      const roomBelow = window.innerHeight - rect.bottom - 12
      setLinePanel(
        roomBelow < LINE_PANEL_MIN_ROOM_PX && rect.top > roomBelow
          ? { pos, left, bottom: window.innerHeight - rect.top + 4, maxHeight: rect.top - 12 }
          : { pos, left, top: rect.bottom + 4, maxHeight: roomBelow }
      )
    }
    container.addEventListener(LINE_REMINDER_EVENT, onOpen)
    return () => container.removeEventListener(LINE_REMINDER_EVENT, onOpen)
  }, [])

  useEffect(() => {
    if (!linePanel) return
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest('.reminder-popover')) return
      setLinePanel(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [linePanel])

  // A line's reminder done or snoozed elsewhere (notification, list, alarm):
  // applied in place, so the caret and the undo history stay.
  useEffect(() => {
    if (!editor) return
    return window.aeronotes.onLineReminderChanged((changedNoteId, lineId, reminder) => {
      if (changedNoteId === noteId) applyLineReminder(editor, lineId, reminder)
    })
  }, [editor, noteId])

  // A detached post-it is a window of its own: Ctrl+F must work wherever the
  // focus sits in it. Dock cards share their window with every other card, so
  // there the shortcut only counts inside the card it was typed in.
  useEffect(() => {
    if (compact) return
    function handleKeyDown(event: KeyboardEvent): void {
      if (!isModKey(event) || event.key.toLowerCase() !== 'f') return
      event.preventDefault()
      openFind()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [compact])

  // The click that opens the menu is already finished when this effect runs,
  // so the very next pointerdown outside the popup closes it.
  useEffect(() => {
    if (!highlightMenu) return
    function handlePointerDown(event: PointerEvent): void {
      if (event.target instanceof Element && event.target.closest('.highlight-color-menu')) return
      setHighlightMenu(null)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [highlightMenu])

  if (!editor) {
    return null
  }

  const panelLine = linePanel ? lineAt(editor, linePanel.pos) : undefined

  const applyHighlight = (color: string): void => {
    editor.chain().focus().extendMarkRange('highlight').setHighlight({ color }).run()
    setHighlightMenu(null)
  }

  const removeHighlight = (): void => {
    editor.chain().focus().extendMarkRange('highlight').unsetHighlight().run()
    setHighlightMenu(null)
  }

  return (
    <div
      ref={containerRef}
      onKeyDown={
        compact
          ? (event) => {
              if (!isModKey(event) || event.key.toLowerCase() !== 'f') return
              event.preventDefault()
              openFind()
            }
          : undefined
      }
      className={`note-editor relative overflow-y-auto text-sm text-black/90 ${
        compact ? 'max-h-80 px-3 py-2' : 'h-full py-3 pl-10 pr-4'
      }`}
    >
      {find && (
        <FindBar
          editor={editor}
          focusToken={find.focusToken}
          onClose={() => setFind(null)}
        />
      )}
      <BubbleToolbar editor={editor} containerRef={containerRef} />
      <LinkHoverCard editor={editor} containerRef={containerRef} />
      {!compact && <BlockDragHandle editor={editor} containerRef={containerRef} noteId={noteId} />}
      {!compact && <TableControls editor={editor} containerRef={containerRef} />}
      <EditorContent editor={editor} />
      {showTemplates && isEmpty && (
        <TemplateCarousel
          showClipboardPill={quickCapture}
          onApply={(templateContent) => {
            editor.commands.setContent(templateContent)
            setIsEmpty(editor.isEmpty)
            onChange?.(editor.getJSON())
          }}
        />
      )}
      {linePanel &&
        panelLine &&
        // On the body: a dock card may be transformed, which would trap a fixed popover inside it.
        createPortal(
          <div
            className="reminder-popover dock-scroll fixed z-50 overflow-y-auto rounded-[var(--radius-lg)] border border-white/15 bg-neutral-900/95 p-1 shadow-2xl"
            style={{ left: linePanel.left, top: linePanel.top, bottom: linePanel.bottom, maxHeight: linePanel.maxHeight }}
          >
            <ReminderPanel
              subject={panelLine.text}
              reminder={panelLine.reminder ?? undefined}
              onSave={(reminder) => setLineReminderAt(editor, linePanel.pos, reminder)}
              onClose={() => setLinePanel(null)}
            />
          </div>,
          document.body
        )}
      {highlightMenu && (
        <div
          className="highlight-color-menu absolute z-50 flex items-center gap-1 rounded-[var(--radius-md)] border border-white/15 bg-neutral-900 p-1.5 shadow-2xl"
          style={{ top: highlightMenu.top, left: Math.max(highlightMenu.left, 0) }}
        >
          {HIGHLIGHT_COLORS.map((color) => (
            <button
              key={color}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyHighlight(color)}
              className="h-5 w-5 rounded border border-white/20 hover:scale-110"
              style={{ background: color }}
              aria-label={t('editor.highlight', { color })}
            />
          ))}
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={removeHighlight}
            className="flex h-5 w-5 items-center justify-center rounded border border-white/20 text-[11px] text-white/70 hover:bg-white/10"
            aria-label={t('editor.removeHighlight')}
            title={t('editor.removeHighlight')}
          >
            <IconClose className="size-3" />
          </button>
        </div>
      )}
    </div>
  )
}
