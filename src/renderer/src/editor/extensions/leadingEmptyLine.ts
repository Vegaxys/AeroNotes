import { Extension } from '@tiptap/core'

/**
 * Backspace on an empty first line removes it and moves the caret to the next
 * block. ProseMirror has nothing to join it with, so it kept the line, and a
 * phone keyboard has no Delete key to remove it the other way.
 */
export const LeadingEmptyLine = Extension.create({
  name: 'leadingEmptyLine',

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { doc, selection } = this.editor.state
        const { $from, empty } = selection
        const isEmptyFirstLine =
          empty && $from.depth === 1 && $from.index(0) === 0 && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0
        if (!isEmptyFirstLine || doc.childCount === 1) return false
        return this.editor.commands.deleteCurrentNode()
      }
    }
  }
})
