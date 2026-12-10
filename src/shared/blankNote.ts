import type { JSONContent } from '@tiptap/core'
import type { Note } from './types'
import { t } from './i18n'
import { reminderEntries } from './reminders'

/** Nodes that are only structure: empty, they hold nothing the user wrote. */
const STRUCTURE_NODES = new Set([
  'doc',
  'paragraph',
  'heading',
  'hardBreak',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'blockquote',
  'codeBlock'
])

function holdsSomething(node: JSONContent): boolean {
  if (node.text !== undefined) return node.text.trim() !== ''
  // An image, a divider or a [[note link]] is content even without any text.
  if (!node.type || !STRUCTURE_NODES.has(node.type)) return true
  return node.content?.some(holdsSomething) ?? false
}

/**
 * A note nobody wrote anything in: no text, no image, the title left as it was
 * created (or erased), no reminder. Closing one discards it instead of keeping
 * an empty card in the list. Reads the content itself, not `contentPreview`,
 * which is blank for a note holding only an image.
 */
export function isBlankNote(note: Note): boolean {
  const title = note.title.trim()
  if (title !== '' && title !== t('note.defaultTitle')) return false
  if (reminderEntries([note]).length > 0) return false
  return !holdsSomething(note.content)
}
