import type { Editor } from '@tiptap/core'
import TaskItem from '@tiptap/extension-task-item'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import type { LineReminder, Reminder } from '@shared/types'
import { t } from '@shared/i18n'
import { armed, completed, formatReminder, isDone, isOverdue, lineAttrsWith } from '@shared/reminders'

/**
 * Fired (bubbling) by a line's reminder chip or « Rappel » button: the host
 * of the editor opens its reminder editor for the line at `pos`.
 */
export const LINE_REMINDER_EVENT = 'aeronotes-line-reminder'

export interface LineReminderEventDetail {
  /** Position of the `taskItem` node when clicked. */
  pos: number
  /** Where the click happened, to anchor a popover. */
  rect: DOMRect
}

/** Marks a transaction that applies a change made outside the editor (it is already consistent). */
const EXTERNAL_PATCH = 'lineReminderPatch'

/**
 * Icons of the chip, from the Vegit library (the same drawings as
 * `@renderer/icons`, whose React components cannot go in this plain-DOM node view).
 */
const CHIP_ICONS = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7V12L15 14"/>',
  alarm:
    '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13L14.5 14.5"/><path d="M3.5 6L6.5 3.5"/><path d="M20.5 6L17.5 3.5"/><path d="M6.5 19.5L5 21"/><path d="M17.5 19.5L19 21"/>',
  repeat:
    '<path d="M17 2.5L20.5 6L17 9.5"/><path d="M3.5 11V9.5C3.5 7.6 5.1 6 7 6H20.5"/><path d="M7 21.5L3.5 18L7 14.5"/><path d="M20.5 13V14.5C20.5 16.4 18.9 18 17 18H3.5"/>'
}

const chipIcon = (name: keyof typeof CHIP_ICONS): string =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CHIP_ICONS[name]}</svg>`

/** Escapes text for `innerHTML` (the date label comes from the locale, never from the user, but stay safe). */
const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const reminderOfNode = (node: ProseMirrorNode): LineReminder | null => (node.attrs.reminder as LineReminder | null) ?? null

function renderChip(chip: HTMLElement, node: ProseMirrorNode): void {
  const reminder = reminderOfNode(node)
  const pending = reminder && !isDone(reminder) ? reminder : null
  if (!pending) {
    chip.dataset.state = 'add'
    chip.innerHTML = `${chipIcon('clock')}<span>${escapeHtml(t('reminder.line'))}</span>`
    chip.title = t('reminder.lineAdd')
    return
  }
  const late = isOverdue(pending, Date.now())
  chip.dataset.state = late ? 'late' : 'set'
  chip.innerHTML = [
    chipIcon(pending.alarm || late ? 'alarm' : 'clock'),
    `<span>${escapeHtml(formatReminder(pending, Date.now()))}</span>`,
    pending.repeat ? chipIcon('repeat') : ''
  ].join('')
  chip.title = t('reminder.lineTitle')
}

/**
 * The checklist line, able to hold its own reminder (Figma A6 · D3b): the
 * `reminder` attribute (a `LineReminder`, synced with the content), a chip at
 * the end of the line (or a « Rappel » button shown on hover), and the rule
 * that ticking the line completes its reminder — a repeating one moves to its
 * next occurrence and the line unticks. The reminder editor itself belongs to
 * the host (see `LINE_REMINDER_EVENT`); changes made elsewhere arrive through
 * `applyLineReminder`.
 */
export const TaskItemWithReminder = TaskItem.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      reminder: {
        default: null,
        // Enter at the end of a line starts a new line without the reminder.
        keepOnSplit: false,
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute('data-reminder')
          if (!raw) return null
          try {
            return JSON.parse(raw) as LineReminder
          } catch {
            return null
          }
        },
        renderHTML: (attributes: { reminder: LineReminder | null }) =>
          attributes.reminder ? { 'data-reminder': JSON.stringify(attributes.reminder) } : {}
      }
    }
  },

  addNodeView() {
    const createParentView = this.parent?.()
    if (!createParentView) return null
    return (props) => {
      const view = createParentView(props)
      const dom = view.dom as HTMLElement
      // TaskItem's own node view leaves it out; styles and lookups (`closest`) rely on it.
      dom.dataset.type = this.name
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.contentEditable = 'false'
      chip.className = 'line-reminder'
      chip.addEventListener('mousedown', (event) => event.preventDefault())
      chip.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const pos = typeof props.getPos === 'function' ? props.getPos() : undefined
        if (typeof pos !== 'number') return
        const detail: LineReminderEventDetail = { pos, rect: chip.getBoundingClientRect() }
        dom.dispatchEvent(new CustomEvent(LINE_REMINDER_EVENT, { bubbles: true, detail }))
      })
      renderChip(chip, props.node)
      dom.append(chip)

      return {
        ...view,
        update: (node, decorations, innerDecorations) => {
          const kept = view.update?.(node, decorations, innerDecorations) ?? false
          if (kept) renderChip(chip, node)
          return kept
        },
        // The chip is ours, not document content: ProseMirror must neither
        // handle its clicks nor re-read the DOM when its label changes.
        stopEvent: (event) => event.target instanceof Node && chip.contains(event.target),
        ignoreMutation: (mutation) =>
          (mutation.target instanceof Node && chip.contains(mutation.target)) || (view.ignoreMutation?.(mutation) ?? false)
      }
    }
  },

  addProseMirrorPlugins() {
    const name = this.name
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey('lineReminders'),
        appendTransaction: (transactions, oldState, newState) => {
          if (!transactions.some((tr) => tr.docChanged)) return null
          if (transactions.some((tr) => tr.getMeta(EXTERNAL_PATCH))) return null

          const wasChecked = new Map<string, boolean>()
          oldState.doc.descendants((node) => {
            const reminder = node.type.name === name ? reminderOfNode(node) : null
            if (reminder) wasChecked.set(reminder.id, Boolean(node.attrs.checked))
          })

          const now = Date.now()
          const seen = new Set<string>()
          let tr: Transaction | null = null
          newState.doc.descendants((node, pos) => {
            if (node.type.name !== name) return
            const reminder = reminderOfNode(node)
            if (!reminder) return
            // A pasted or duplicated line keeps its own copy of the reminder.
            const id = seen.has(reminder.id) ? crypto.randomUUID() : reminder.id
            seen.add(id)
            let next: Reminder = reminder
            const checked = Boolean(node.attrs.checked)
            const before = wasChecked.get(reminder.id)
            if (before === false && checked && !isDone(reminder)) next = completed(reminder, now)
            else if (before === true && !checked && isDone(reminder)) {
              const { doneAt: _done, ...reopened } = reminder
              next = armed(reopened, now)
            }
            if (next === reminder && id === reminder.id) return
            tr ??= newState.tr
            tr.setNodeMarkup(pos, undefined, lineAttrsWith(node.attrs, id, next))
          })
          return tr
        }
      })
    ]
  }
})

/** The `taskItem` holding line reminder `lineId`, if the document still has it. */
function findLine(editor: Editor, lineId: string): { node: ProseMirrorNode; pos: number } | undefined {
  let found: { node: ProseMirrorNode; pos: number } | undefined
  editor.state.doc.descendants((node, pos) => {
    if (found) return false
    if (node.type.name === 'taskItem' && reminderOfNode(node)?.id === lineId) found = { node, pos }
    return !found
  })
  return found
}

/**
 * Applies to an open editor a line reminder changed elsewhere (notification,
 * list, alarm), without remounting it: the caret and the undo history stay.
 * Not an undo step. A no-op when the editor already shows that state.
 */
export function applyLineReminder(editor: Editor, lineId: string, reminder: Reminder | null): void {
  const line = findLine(editor, lineId)
  if (!line) return
  const attrs = lineAttrsWith(line.node.attrs, lineId, reminder ?? undefined)
  if (JSON.stringify(attrs.reminder) === JSON.stringify(line.node.attrs.reminder) && attrs.checked === line.node.attrs.checked) return
  const tr = editor.state.tr.setNodeMarkup(line.pos, undefined, attrs)
  tr.setMeta(EXTERNAL_PATCH, true).setMeta('addToHistory', false)
  editor.view.dispatch(tr)
}

/** The line at `pos` and its reminder, for the host's reminder editor. */
export function lineAt(editor: Editor, pos: number): { text: string; reminder: LineReminder | null } | undefined {
  const node = editor.state.doc.nodeAt(pos)
  if (!node || node.type.name !== 'taskItem') return undefined
  return { text: node.firstChild?.textContent.trim() ?? '', reminder: reminderOfNode(node) }
}

/**
 * Sets (undefined = removes) the reminder of the line at `pos`, from the
 * host's reminder editor. The line keeps its reminder id, or gets one; the
 * edit is an ordinary undo step and saves with the content.
 */
export function setLineReminderAt(editor: Editor, pos: number, reminder: Reminder | undefined): void {
  const node = editor.state.doc.nodeAt(pos)
  if (!node || node.type.name !== 'taskItem') return
  const id = reminderOfNode(node)?.id ?? crypto.randomUUID()
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, lineAttrsWith(node.attrs, id, reminder)))
}
