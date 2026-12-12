import type { Editor } from '@tiptap/core'
import { t } from '@shared/i18n'

export type BlockFormatId =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock'

export interface BlockFormat {
  id: BlockFormatId
  label: () => string
  isActive: (editor: Editor) => boolean
  /** Applies the format to the blocks the selection touches; picking the active one again takes it off. */
  toggle: (editor: Editor) => void
}

const LEVELS = [1, 2, 3] as const

/** A block is plain text when it carries none of the other formats. */
const isPlainText = (editor: Editor): boolean =>
  !LEVELS.some((level) => editor.isActive('heading', { level })) &&
  !['bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock'].some((name) => editor.isActive(name))

/**
 * Every Markdown block format a selection can be turned into, shared by the
 * desktop bubble and the mobile bar so both offer the same set. Insertions
 * (table, image, divider) stay in the slash menu: they add a block rather
 * than reformat the selected one.
 */
export const BLOCK_FORMATS: BlockFormat[] = [
  {
    id: 'paragraph',
    label: () => t('mobile.style.text'),
    isActive: isPlainText,
    toggle: (editor) => editor.chain().focus().clearNodes().run() // also leaves a list or a quote
  },
  ...LEVELS.map(
    (level): BlockFormat => ({
      id: `heading${level}`,
      label: () => t(`slash.heading${level}`),
      isActive: (editor) => editor.isActive('heading', { level }),
      toggle: (editor) => editor.chain().focus().toggleHeading({ level }).run()
    })
  ),
  {
    id: 'bulletList',
    label: () => t('slash.bulletList'),
    isActive: (editor) => editor.isActive('bulletList'),
    toggle: (editor) => editor.chain().focus().toggleBulletList().run()
  },
  {
    id: 'orderedList',
    label: () => t('slash.numberedList'),
    isActive: (editor) => editor.isActive('orderedList'),
    toggle: (editor) => editor.chain().focus().toggleOrderedList().run()
  },
  {
    id: 'taskList',
    label: () => t('slash.checklist'),
    isActive: (editor) => editor.isActive('taskList'),
    toggle: (editor) => editor.chain().focus().toggleTaskList().run()
  },
  {
    id: 'blockquote',
    label: () => t('slash.quote'),
    isActive: (editor) => editor.isActive('blockquote'),
    toggle: (editor) => editor.chain().focus().toggleBlockquote().run()
  },
  {
    id: 'codeBlock',
    label: () => t('mobile.style.code'),
    isActive: (editor) => editor.isActive('codeBlock'),
    toggle: (editor) => editor.chain().focus().toggleCodeBlock().run()
  }
]

/**
 * The formats in two groups that fit a toolbar row or page: text and heading
 * styles, then lists and other containers.
 */
export const BLOCK_FORMAT_GROUPS: BlockFormat[][] = [BLOCK_FORMATS.slice(0, 4), BLOCK_FORMATS.slice(4)]
