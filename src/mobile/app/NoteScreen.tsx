import { useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { Note } from '@shared/types'
import { t } from '@shared/i18n'
import { pendingCount } from '@shared/reminders'
import { noteColorToCss } from '@shared/colorPalette'
import { EditorContent, useEditor } from '@tiptap/react'
import { Capacitor } from '@capacitor/core'
import { Keyboard } from '@capacitor/keyboard'
import { imagePasteDropProps } from '@renderer/editor/imagePasteDrop'
import { listPasteProps } from '@renderer/editor/listPaste'
import { TemplateCarousel } from '@renderer/editor/TemplateCarousel'
import { LINE_REMINDER_EVENT, applyLineReminder, lineAt, setLineReminderAt, type LineReminderEventDetail } from '@renderer/editor/extensions/lineReminder'
import { useEditingLocked } from '@renderer/state/useEditingLocked'
import { MobileEditToolbar } from '../editor/MobileEditToolbar'
import { createMobileEditorExtensions } from '../editor/mobileEditorExtensions'
import { IconArrowLeft, IconCheck, IconClock, IconMoreHorizontal, IconPencil } from '@renderer/icons'
import { ReminderSheet } from './ReminderSheet'
import { NOTE_SHEET_TRANSITION } from './viewTransition'
import '@renderer/styles/editor.css'

/** Holding a checklist line this long opens its reminder (Figma A6). */
const LONG_PRESS_MS = 500
const LONG_PRESS_SLOP_PX = 10

/** Document position of the checklist line drawn by `item`, found through ProseMirror's own DOM mapping. */
function taskItemPos(editor: Editor, item: Element): number | undefined {
  let found: number | undefined
  editor.state.doc.descendants((node, pos) => {
    if (found !== undefined) return false
    if (node.type.name === 'taskItem' && editor.view.nodeDOM(pos) === item) found = pos
    return found === undefined
  })
  return found
}

/** Position of the checklist line holding the caret, if any. */
function caretTaskItemPos(editor: Editor): number | undefined {
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === 'taskItem') return $from.before(depth)
  }
  return undefined
}

interface NoteScreenProps {
  note: Note
  editing: boolean
  onEditingChange: (editing: boolean) => void
  onClose: () => void
  onActions: () => void
}

function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const show = Keyboard.addListener('keyboardWillShow', () => setVisible(true))
    const hide = Keyboard.addListener('keyboardWillHide', () => setVisible(false))
    return () => {
      void show.then((handle) => handle.remove())
      void hide.then((handle) => handle.remove())
    }
  }, [])
  return visible
}

/**
 * A note full screen (Figma boards 04–06). Read mode by default: links open
 * the browser, checkboxes and toggles still work, nothing else changes by
 * accident while scrolling. The pencil switches to edit mode with the
 * contextual toolbar above the keyboard. While the startup sync holds the
 * notes read-only, edit mode waits for it.
 */
export function NoteScreen({ note, editing, onEditingChange, onClose, onActions }: NoteScreenProps): React.JSX.Element {
  const locked = useEditingLocked()
  const editable = editing && !locked
  const keyboardVisible = useKeyboardVisible()
  const containerRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState(note.title)
  const [isEmpty, setIsEmpty] = useState(false)
  /** Position of the checklist line whose reminder sheet is open. */
  const [linePos, setLinePos] = useState<number | null>(null)
  const extensions = useMemo(() => createMobileEditorExtensions(note.id), [note.id])
  const reminderCount = pendingCount(note)

  const editor = useEditor({
    immediatelyRender: true,
    editable: false,
    extensions,
    content: note.content,
    editorProps: { ...imagePasteDropProps, ...listPasteProps, attributes: { spellcheck: 'true' } },
    onCreate: ({ editor: e }) => setIsEmpty(e.isEmpty),
    onUpdate: ({ editor: e }) => {
      setIsEmpty(e.isEmpty)
      window.aeronotes.updateNoteContent(note.id, e.getJSON())
    }
  })

  // A title changed on another machine shows up, unless the user is typing in it.
  useEffect(() => {
    if (document.activeElement !== titleRef.current) setTitle(note.title)
  }, [note.title])

  useEffect(() => {
    if (!editor) return
    editor.setEditable(editable)
    // Leaving edit mode closes the keyboard: nothing is left to type into.
    if (editable) {
      editor.commands.focus(editor.isEmpty ? 'start' : 'end')
      // Opened by the launcher shortcut, no tap led here: a focus from script
      // alone does not always bring the WebView's keyboard up.
      if (Capacitor.isNativePlatform()) void Keyboard.show()
    } else editor.commands.blur()
  }, [editor, editable])

  // A box ticked, in either mode: written here, and TaskItem's own handler is
  // kept from running. In edit mode it focuses the editor, and Tiptap's focus
  // on Android calls `dom.focus()` without `preventScroll`: the view jumped
  // to the caret, usually at the end of the note. In read mode it would undo
  // the tick.
  useEffect(() => {
    const container = containerRef.current
    if (!container || !editor) return
    const onChange = (event: Event): void => {
      const input = event.target
      if (!(input instanceof HTMLInputElement) || input.type !== 'checkbox') return
      event.stopPropagation() // capture phase: the checkbox's own listener never sees it
      const item = input.closest('li[data-type="taskItem"]')
      const pos = item ? taskItemPos(editor, item) : undefined
      const node = pos !== undefined ? editor.state.doc.nodeAt(pos) : null
      if (pos === undefined || !node) return
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: input.checked }))
    }
    container.addEventListener('change', onChange, true)
    return () => container.removeEventListener('change', onChange, true)
  }, [editor])

  // A line's reminder: its chip, or a long press on the line in read mode (Figma A6).
  useEffect(() => {
    const container = containerRef.current
    if (!container || !editor) return
    const onChip = (event: Event): void => setLinePos((event as CustomEvent<LineReminderEventDetail>).detail.pos)
    let press: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null
    const cancelPress = (): void => {
      if (press) clearTimeout(press.timer)
      press = null
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (editor.isEditable || !(event.target instanceof Element)) return
      if (event.target.closest('label, .line-reminder, a')) return
      const item = event.target.closest('li[data-type="taskItem"]')
      if (!item) return
      press = {
        x: event.clientX,
        y: event.clientY,
        timer: setTimeout(() => {
          press = null
          const pos = taskItemPos(editor, item)
          if (pos === undefined) return
          navigator.vibrate?.(15)
          window.getSelection()?.removeAllRanges()
          setLinePos(pos)
        }, LONG_PRESS_MS)
      }
    }
    const onPointerMove = (event: PointerEvent): void => {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_SLOP_PX) cancelPress()
    }
    // The long press is ours on a checklist line: no text-selection menu over the sheet.
    const onContextMenu = (event: Event): void => {
      if (!editor.isEditable && event.target instanceof Element && event.target.closest('li[data-type="taskItem"]')) event.preventDefault()
    }
    container.addEventListener(LINE_REMINDER_EVENT, onChip)
    container.addEventListener('pointerdown', onPointerDown)
    container.addEventListener('pointermove', onPointerMove)
    container.addEventListener('pointerup', cancelPress)
    container.addEventListener('pointercancel', cancelPress)
    container.addEventListener('contextmenu', onContextMenu)
    return () => {
      cancelPress()
      container.removeEventListener(LINE_REMINDER_EVENT, onChip)
      container.removeEventListener('pointerdown', onPointerDown)
      container.removeEventListener('pointermove', onPointerMove)
      container.removeEventListener('pointerup', cancelPress)
      container.removeEventListener('pointercancel', cancelPress)
      container.removeEventListener('contextmenu', onContextMenu)
    }
  }, [editor])

  // A line's reminder done or snoozed from a notification or a list: applied in place.
  useEffect(() => {
    if (!editor) return
    return window.aeronotes.onLineReminderChanged((noteId, lineId, reminder) => {
      if (noteId === note.id) applyLineReminder(editor, lineId, reminder)
    })
  }, [editor, note.id])

  const sheetLine = editor && linePos !== null ? lineAt(editor, linePos) : undefined

  const hideKeyboard = (): void => {
    editor?.commands.blur()
    if (Capacitor.isNativePlatform()) void Keyboard.hide()
  }

  return (
    <div className="safe-top fixed inset-0 z-20 flex flex-col bg-m-bg">
      <div
        // In read mode the post-it runs under the gesture bar: one element, so
        // a gradient stays continuous to the bottom edge.
        className={`relative mx-2.5 mt-1 flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[28px] text-m-ink ${
          editable && editor ? '' : 'safe-bottom'
        }`}
        style={{ background: noteColorToCss(note.color), viewTransitionName: NOTE_SHEET_TRANSITION }}
      >
        <div className="flex items-center gap-2.5 px-3 pt-3">
          <button type="button" aria-label={t('mobile.back')} className="glass-button" onClick={onClose}>
            <IconArrowLeft />
          </button>
          <span className="flex-1" />
          {!editing && (
            <button type="button" aria-label={t('mobile.noteActions')} className="glass-button" onClick={onActions}>
              <IconMoreHorizontal />
            </button>
          )}
          {editing ? (
            <button
              type="button"
              aria-label={t('mobile.done')}
              className="glass-button bg-accent text-m-ink"
              onClick={() => onEditingChange(false)}
            >
              <IconCheck />
            </button>
          ) : (
            <button
              type="button"
              aria-label={t('mobile.edit')}
              className="glass-button disabled:opacity-50"
              disabled={locked}
              onClick={() => onEditingChange(true)}
            >
              <IconPencil />
            </button>
          )}
        </div>
        <div ref={containerRef} className="note-editor mobile-note no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-12 text-base leading-relaxed">
          <input
            ref={titleRef}
            value={title}
            readOnly={!editable}
            placeholder={t('note.untitled')}
            onChange={(event) => {
              setTitle(event.target.value)
              window.aeronotes.setNoteTitle(note.id, event.target.value)
            }}
            // Without a hint, Chrome gives the keyboard a « next » key when a
            // focusable element follows, and that key moves the focus by itself
            // without any keydown: the caret did not reach the note. « enter »
            // makes Gboard send a real Enter, handled here.
            enterKeyHint="enter"
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              editor?.commands.focus('start')
            }}
            className="mb-1 w-full bg-transparent text-[28px] leading-tight font-extrabold outline-none placeholder:text-m-ink/40"
          />
          {/* Every pending reminder of the note, its lines' included: one at the bottom is not forgotten. */}
          {reminderCount > 0 && (
            <p className="mb-2 flex">
              <span className="flex items-center gap-1 rounded-full bg-m-ink/10 py-0.5 pr-2.5 pl-1.5 text-[13px] font-medium">
                <IconClock width={14} height={14} />
                {t(reminderCount === 1 ? 'reminders.count.one' : 'reminders.count.many', { count: reminderCount })}
              </span>
            </p>
          )}
          {editor && <EditorContent editor={editor} />}
          {editable && isEmpty && editor && (
            <TemplateCarousel
              onApply={(content) => {
                editor.commands.setContent(content)
                setIsEmpty(editor.isEmpty)
                window.aeronotes.updateNoteContent(note.id, editor.getJSON())
              }}
            />
          )}
        </div>
        {locked && (
          <div role="status" className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
            <span className="rounded-full bg-m-ink/85 px-3 py-1.5 text-xs text-white">{t('sync.editingLocked')}</span>
          </div>
        )}
      </div>
      {editable && editor && (
        // Above the keyboard there is no navigation bar to clear.
        <div className={keyboardVisible ? '' : 'safe-bottom bg-m-raised'}>
          <MobileEditToolbar
            editor={editor}
            onHideKeyboard={hideKeyboard}
            onLineReminder={() => {
              const pos = caretTaskItemPos(editor)
              if (pos === undefined) return
              hideKeyboard()
              setLinePos(pos)
            }}
          />
        </div>
      )}
      {editor && linePos !== null && sheetLine && (
        <ReminderSheet
          heading={t('reminder.lineTitle')}
          subject={sheetLine.text}
          reminder={sheetLine.reminder ?? undefined}
          onSave={(reminder) => setLineReminderAt(editor, linePos, reminder)}
          onClose={() => setLinePos(null)}
        />
      )}
    </div>
  )
}
