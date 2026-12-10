import { useState } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { HIGHLIGHT_COLORS } from '@renderer/editor/highlightColors'
import { normalizeWebUrl } from '@renderer/editor/linkUrl'
import { TEXT_COLORS } from '@renderer/editor/textColors'
import { LinkSheet } from './LinkSheet'
import { t } from '@shared/i18n'
import {
  IconBrush,
  IconCheckSquare,
  IconClock,
  IconImage,
  IconKeyboard,
  IconLink,
  IconList,
  IconPlus,
  IconRedo,
  IconTrash,
  IconUndo
} from '@renderer/icons'

interface MobileEditToolbarProps {
  editor: Editor
  onHideKeyboard: () => void
  /** The caret is on a checklist line and its clock was pressed: open that line's reminder. */
  onLineReminder: () => void
}

interface ToolButtonProps {
  label: string
  active?: boolean
  disabled?: boolean
  danger?: boolean
  onPress: () => void
  children: React.ReactNode
  className?: string
}

/**
 * Pressing a tool must not take the focus from the editor: that would close
 * the keyboard and drop the selection the tool is about to format.
 */
const keepEditorFocus = (event: React.SyntheticEvent): void => event.preventDefault()

function ToolButton({ label, active, disabled, danger, onPress, children, className = '' }: ToolButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onPointerDown={keepEditorFocus}
      onMouseDown={keepEditorFocus}
      onClick={onPress}
      className={`tool-button press flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl px-2 text-[17px] disabled:opacity-35 ${
        active ? 'text-accent' : danger ? 'text-m-danger' : 'text-m-text'
      } ${className}`}
    >
      {children}
    </button>
  )
}

const Separator = (): React.JSX.Element => <span className="mx-1 h-6 w-px shrink-0 bg-white/10" />

type Palette = 'text' | 'highlight' | 'block' | null

type BlockStyle = 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'blockquote' | 'orderedList' | 'codeBlock'

/** The block row: what Markdown's `#`, `>`, `1.` and fences give on a keyboard that has none of them handy. */
const BLOCK_STYLES: Array<{ style: BlockStyle; label: () => string; glyph: React.ReactNode }> = [
  { style: 'paragraph', label: () => t('mobile.style.text'), glyph: <span className="text-[15px]">Aa</span> },
  { style: 'heading1', label: () => t('slash.heading1'), glyph: <b className="text-[19px]">H1</b> },
  { style: 'heading2', label: () => t('slash.heading2'), glyph: <b className="text-[16px]">H2</b> },
  { style: 'heading3', label: () => t('slash.heading3'), glyph: <b className="text-[14px]">H3</b> },
  { style: 'blockquote', label: () => t('slash.quote'), glyph: <span className="font-serif text-[22px] leading-none">“</span> },
  { style: 'orderedList', label: () => t('slash.numberedList'), glyph: <span className="text-[14px] font-semibold">1.</span> },
  { style: 'codeBlock', label: () => t('mobile.style.code'), glyph: <span className="font-mono text-[13px]">{'{ }'}</span> }
]

/**
 * Bar pinned above the keyboard in edit mode. It swaps its tools with the
 * selection (Figma « edit-toolbar »): caret → blocks and history, text
 * selected → inline marks, caret in a table → rows and columns.
 */
export function MobileEditToolbar({ editor, onHideKeyboard, onLineReminder }: MobileEditToolbarProps): React.JSX.Element {
  const [palette, setPalette] = useState<Palette>(null)
  /** Text of the selection being linked, while the link sheet is open. */
  const [linkText, setLinkText] = useState<string | null>(null)
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      hasSelection: !e.state.selection.empty,
      inTable: e.isActive('table'),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      headingLevel: ([1, 2, 3] as const).find((level) => e.isActive('heading', { level })) ?? 0,
      blockquote: e.isActive('blockquote'),
      orderedList: e.isActive('orderedList'),
      codeBlock: e.isActive('codeBlock'),
      taskList: e.isActive('taskList'),
      bulletList: e.isActive('bulletList'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      textColor: e.getAttributes('textStyle').color as string | undefined
    })
  })

  const chain = () => editor.chain().focus()

  // Opens the shared slash menu: it only triggers at a word start.
  const openInsertMenu = (): void => {
    const { from } = editor.state.selection
    const before = editor.state.doc.textBetween(Math.max(0, from - 1), from)
    chain().insertContent(before && before !== ' ' ? ' /' : '/').run()
  }

  const isStyleActive = (style: BlockStyle): boolean => {
    switch (style) {
      case 'paragraph':
        return !state.headingLevel && !state.blockquote && !state.orderedList && !state.codeBlock && !state.bulletList && !state.taskList
      case 'heading1':
        return state.headingLevel === 1
      case 'heading2':
        return state.headingLevel === 2
      case 'heading3':
        return state.headingLevel === 3
      default:
        return state[style]
    }
  }

  // Picking the active style again takes it off, as on the desktop's toolbar.
  const applyBlockStyle = (style: BlockStyle): void => {
    switch (style) {
      case 'paragraph':
        chain().clearNodes().run() // also leaves a list or a quote: plain text
        break
      case 'heading1':
        chain().toggleHeading({ level: 1 }).run()
        break
      case 'heading2':
        chain().toggleHeading({ level: 2 }).run()
        break
      case 'heading3':
        chain().toggleHeading({ level: 3 }).run()
        break
      case 'blockquote':
        chain().toggleBlockquote().run()
        break
      case 'orderedList':
        chain().toggleOrderedList().run()
        break
      case 'codeBlock':
        chain().toggleCodeBlock().run()
        break
    }
  }

  const blockStyleButton = (
    <ToolButton
      label={t('mobile.blockStyle')}
      active={palette === 'block' || state.headingLevel > 0}
      onPress={() => togglePalette('block')}
      className="text-base font-bold"
    >
      {state.headingLevel ? `H${state.headingLevel}` : 'Aa'}
    </ToolButton>
  )

  const insertImage = async (): Promise<void> => {
    const src = await window.aeronotes.importImage()
    if (src) chain().setImage({ src }).run()
  }

  const toggleLink = (): void => {
    if (state.link) {
      chain().extendMarkRange('link').unsetLink().run()
      return
    }
    const { from, to } = editor.state.selection
    setLinkText(editor.state.doc.textBetween(from, to, ' '))
  }

  const applyLink = (url: string): void => {
    chain().extendMarkRange('link').setLink({ href: normalizeWebUrl(url) }).run()
  }

  const togglePalette = (which: Exclude<Palette, null>): void => setPalette((p) => (p === which ? null : which))

  const mode = state.inTable ? 'table' : state.hasSelection ? 'selection' : 'caret'
  let tools: React.ReactNode
  if (state.inTable) {
    tools = (
      <>
        <ToolButton label={t('table.addRow')} onPress={() => chain().addRowAfter().run()} className="text-sm font-medium">+ {t('mobile.table.row')}</ToolButton>
        <ToolButton label={t('table.addColumn')} onPress={() => chain().addColumnAfter().run()} className="text-sm font-medium">+ {t('mobile.table.column')}</ToolButton>
        <ToolButton label={t('table.deleteRow')} onPress={() => chain().deleteRow().run()} className="text-sm font-medium">− {t('mobile.table.row')}</ToolButton>
        <ToolButton label={t('table.deleteColumn')} onPress={() => chain().deleteColumn().run()} className="text-sm font-medium">− {t('mobile.table.column')}</ToolButton>
        <Separator />
        <ToolButton label={t('table.deleteTable')} danger onPress={() => chain().deleteTable().run()}><IconTrash /></ToolButton>
      </>
    )
  } else if (state.hasSelection) {
    tools = (
      <>
        <ToolButton label={t('settings.shortcut.bold')} active={state.bold} onPress={() => chain().toggleBold().run()}><b>B</b></ToolButton>
        <ToolButton label={t('settings.shortcut.italic')} active={state.italic} onPress={() => chain().toggleItalic().run()}><i className="font-serif">I</i></ToolButton>
        <ToolButton label={t('settings.shortcut.strike')} active={state.strike} onPress={() => chain().toggleStrike().run()}><s>S</s></ToolButton>
        <ToolButton label={t('settings.shortcut.code')} active={state.code} onPress={() => chain().toggleCode().run()} className="font-mono text-sm">{'</>'}</ToolButton>
        <ToolButton label={t('editor.webLink')} active={state.link} onPress={toggleLink}><IconLink /></ToolButton>
        <Separator />
        <ToolButton label={t('mobile.textColor')} active={palette === 'text'} onPress={() => togglePalette('text')}>
          <span className="flex flex-col items-center leading-none">
            <b>A</b>
            <span className="mt-0.5 h-[3px] w-4 rounded-full" style={{ background: state.textColor ?? '#fbbf24' }} />
          </span>
        </ToolButton>
        <ToolButton label={t('mobile.highlight')} active={palette === 'highlight'} onPress={() => togglePalette('highlight')}><IconBrush /></ToolButton>
        {blockStyleButton}
      </>
    )
  } else {
    tools = (
      <>
        <ToolButton label={t('mobile.insertBlock')} active onPress={openInsertMenu}><IconPlus /></ToolButton>
        {blockStyleButton}
        <ToolButton label={t('slash.checklist')} active={state.taskList} onPress={() => chain().toggleTaskList().run()}><IconCheckSquare /></ToolButton>
        {state.taskList && (
          <ToolButton label={t('reminder.lineAdd')} onPress={onLineReminder}><IconClock /></ToolButton>
        )}
        <ToolButton label={t('slash.bulletList')} active={state.bulletList} onPress={() => chain().toggleBulletList().run()}><IconList /></ToolButton>
        <ToolButton label={t('slash.image')} onPress={() => void insertImage()}><IconImage /></ToolButton>
        <Separator />
        <ToolButton label={t('mobile.undo')} disabled={!state.canUndo} onPress={() => chain().undo().run()}><IconUndo /></ToolButton>
        <ToolButton label={t('mobile.redo')} disabled={!state.canRedo} onPress={() => chain().redo().run()}><IconRedo /></ToolButton>
      </>
    )
  }

  const swatches = palette === 'text' ? TEXT_COLORS : HIGHLIGHT_COLORS
  return (
    <div className="border-t border-white/10 bg-m-raised">
      {palette === 'block' && !state.inTable && (
        <div className="anim-palette-in flex items-center gap-1 overflow-x-auto border-b border-white/10 px-1.5 py-1 [scrollbar-width:none]">
          {BLOCK_STYLES.map(({ style, label, glyph }) => (
            <ToolButton key={style} label={label()} active={isStyleActive(style)} onPress={() => applyBlockStyle(style)}>
              {glyph}
            </ToolButton>
          ))}
        </div>
      )}
      {(palette === 'text' || palette === 'highlight') && state.hasSelection && (
        <div className="anim-palette-in flex items-center gap-3 border-b border-white/10 px-4 py-2">
          {swatches.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              onPointerDown={keepEditorFocus}
              onMouseDown={keepEditorFocus}
              onClick={() => {
                if (palette === 'text') chain().setColor(color).run()
                else chain().toggleHighlight({ color }).run()
              }}
              className={`press h-8 w-8 border border-white/20 ${palette === 'text' ? 'rounded-full' : 'rounded-md'}`}
              style={{ background: color }}
            />
          ))}
          <button
            type="button"
            onPointerDown={keepEditorFocus}
            onMouseDown={keepEditorFocus}
            onClick={() => (palette === 'text' ? chain().unsetColor().run() : chain().unsetHighlight().run())}
            className="ml-auto rounded-lg px-3 py-1.5 text-sm text-white/70"
          >
            {t('editor.removeColor')}
          </button>
        </div>
      )}
      <div className="flex h-14 items-center px-1.5">
        {/* Keyed by mode: a new tool set replays the rise-in animation. */}
        <div key={mode} className="anim-tools-in flex min-w-0 flex-1 items-center overflow-x-auto [scrollbar-width:none]">
          {tools}
        </div>
        <ToolButton label={t('mobile.hideKeyboard')} onPress={onHideKeyboard} className="text-white/60"><IconKeyboard /></ToolButton>
      </div>
      {linkText !== null && <LinkSheet text={linkText} onSave={applyLink} onClose={() => setLinkText(null)} />}
    </div>
  )
}
