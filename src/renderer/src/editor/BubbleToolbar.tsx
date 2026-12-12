import { useEffect, useMemo, useRef, useState } from 'react'
import { BubbleMenu } from '@tiptap/react/menus'
import { useEditorState, type Editor } from '@tiptap/react'
import { t } from '@shared/i18n'
import { BLOCK_FORMAT_GROUPS, BLOCK_FORMATS, type BlockFormatId } from './blockFormats'
import { HIGHLIGHT_COLORS } from './highlightColors'
import { normalizeWebUrl } from './linkUrl'
import { TEXT_COLORS } from './textColors'
import { useToolbarPages } from './useToolbarPages'
import {
  IconCheckSquare,
  IconClose,
  IconFile,
  IconFolder,
  IconGlobe,
  IconLink,
  IconList,
  IconQuote
} from '@renderer/icons'

interface BubbleToolbarProps {
  editor: Editor
  /** The note's scroll container: the bubble stays inside its visible area and follows its scrolling. */
  containerRef: React.RefObject<HTMLDivElement | null>
}

/** Room kept between the bubble and the edges of the note's visible area. */
const EDGE_PADDING_PX = 8

/** The bubble lives on the body (see the options below), never inside the note. */
const appendToBody = (): HTMLElement => document.body

interface ToolbarButtonProps {
  active: boolean
  onClick: () => void
  /** Tooltip and accessible name, for buttons whose glyph alone is not self-explanatory. */
  label?: string
  children: React.ReactNode
}

function ToolbarButton({ active, onClick, label, children }: ToolbarButtonProps): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`flex h-7 min-w-7 items-center justify-center rounded-[var(--radius-sm)] px-1.5 text-xs font-medium text-white/90 ${
        active ? 'bg-white/25' : 'hover:bg-white/10'
      }`}
    >
      {children}
    </button>
  )
}

/** Desktop glyph of each block format, sized for the bubble's 28 px buttons. */
const BLOCK_GLYPHS: Record<BlockFormatId, React.ReactNode> = {
  paragraph: 'Aa',
  heading1: 'H1',
  heading2: 'H2',
  heading3: 'H3',
  bulletList: <IconList className="size-4 shrink-0" />,
  orderedList: '1.',
  taskList: <IconCheckSquare className="size-4 shrink-0" />,
  blockquote: <IconQuote className="size-4 shrink-0" />,
  codeBlock: <span className="font-mono">{'{ }'}</span>
}

const PAGE_COUNT = 2

/**
 * Floating toolbar over a text selection, in two pages: inline marks and
 * colors, then block formats (headings, lists, quote, code). The mouse wheel
 * or a touch swipe over it turns the page; the dots under it do too.
 */
export function BubbleToolbar({ editor, containerRef }: BubbleToolbarProps): React.JSX.Element | null {
  const { page, goTo, reset, pageMotion, gestureRef } = useToolbarPages(PAGE_COUNT)
  const [container, setContainer] = useState<HTMLElement | undefined>()
  useEffect(() => setContainer(containerRef.current ?? undefined), [containerRef])

  // Floating, fixed on the body: placed inside the note's scroll container,
  // an absolute bubble below the last line stretched the scroll area instead
  // of floating, and a dock card's transform would trap a fixed one. Flip,
  // shift and hide measure against the note's visible area, so a selection
  // taller than the note gets the bubble laid over it (shift on the cross
  // axis) rather than pushed off the window. Memoized: the menu dispatches
  // an options update transaction whenever this object changes.
  const menuOptions = useMemo(
    () => ({
      strategy: 'fixed' as const,
      scrollTarget: container,
      offset: 8,
      flip: { boundary: container, padding: EDGE_PADDING_PX },
      shift: { boundary: container, padding: EDGE_PADDING_PX, crossAxis: true },
      hide: { boundary: container }, // selection scrolled out of the note
      onHide: reset // a new selection opens on the marks page again
    }),
    [container, reset]
  )
  // The editor does not re-render its children on each transaction: without
  // this subscription the pressed states would lag behind the selection.
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link') || e.isActive('localLink'),
      textColor: e.getAttributes('textStyle').color as string | undefined,
      highlights: HIGHLIGHT_COLORS.filter((color) => e.isActive('highlight', { color })),
      blocks: BLOCK_FORMATS.filter((format) => format.isActive(e)).map((format) => format.id)
    })
  })
  const activeColor = active.textColor
  // 'menu' = the file/folder/web choice list, 'url' = the inline URL input.
  const [linkMenu, setLinkMenu] = useState<'closed' | 'menu' | 'url'>('closed')
  const [urlDraft, setUrlDraft] = useState('')
  const linkMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (linkMenu === 'closed') return
    function handlePointerDown(event: PointerEvent): void {
      if (event.target instanceof Node && !linkMenuRef.current?.contains(event.target)) {
        setLinkMenu('closed')
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [linkMenu])

  const applyLocalLink = async (kind: 'file' | 'folder'): Promise<void> => {
    setLinkMenu('closed')
    const path = await window.aeronotes.pickLocalPath(kind)
    if (!path) return
    // Mark on the current selection: the link lands in the middle of the text.
    editor.chain().focus().setLocalLink({ path, kind }).run()
  }

  const openUrlInput = (): void => {
    setUrlDraft((editor.getAttributes('link').href as string | undefined) ?? '')
    setLinkMenu('url')
  }

  const applyWebLink = (): void => {
    const url = urlDraft.trim()
    setLinkMenu('closed')
    if (!url) return
    editor.chain().focus().extendMarkRange('link').setLink({ href: normalizeWebUrl(url) }).run()
  }

  const removeLinks = (): void => {
    setLinkMenu('closed')
    editor.chain().focus().extendMarkRange('link').unsetLink().unsetLocalLink().run()
  }

  // Mounted once the note's container is known: the menu skips the first
  // options update after it registers, so a boundary that arrived one render
  // late would never reach it.
  if (!container) return null

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="textBubbleMenu"
      appendTo={appendToBody}
      options={menuOptions}
      // data-mouse-live: in the overlay window the bubble can overflow the
      // dock's rect; the marker keeps it inside the click-through hit-test.
      data-mouse-live=""
      // Opaque and above everything in the editor: positioned content (the
      // block drag handle at z-10, among others) used to paint over it, and
      // a 95% background let the text show through. Fixed rows per page
      // rather than a wrapping flex, which left a lone swatch dangling on a
      // third line.
      className="z-50 flex w-max flex-col gap-1 rounded-[var(--radius-md)] border border-white/15 bg-neutral-900 p-1 shadow-2xl"
    >
      {/* Pages stacked in one grid cell: the bubble keeps the size of the
          largest page, so turning a page never moves the buttons under the cursor. */}
      <div ref={gestureRef} className="grid touch-pan-y overflow-hidden">
        <div
          className={`col-start-1 row-start-1 flex flex-col gap-1 ${pageMotion(0).className}`}
          style={pageMotion(0).style}
        >
          <div className="flex items-center gap-1">
            <ToolbarButton active={active.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
              B
            </ToolbarButton>
            <ToolbarButton active={active.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
              i
            </ToolbarButton>
            <ToolbarButton active={active.strike} onClick={() => editor.chain().focus().toggleStrike().run()}>
              S
            </ToolbarButton>
            <ToolbarButton active={active.code} onClick={() => editor.chain().focus().toggleCode().run()}>
              {'</>'}
            </ToolbarButton>
            <ToolbarButton
              active={active.link || linkMenu !== 'closed'}
              onClick={() => setLinkMenu(linkMenu === 'closed' ? 'menu' : 'closed')}
            >
              <IconLink className="size-4 shrink-0" />
            </ToolbarButton>
          </div>
          <div className="flex items-center gap-1 px-1 pb-0.5">
            {TEXT_COLORS.map((color) => (
              <button
                key={color}
                onClick={() => editor.chain().focus().setColor(color).run()}
                className={`h-5 w-5 rounded-full border border-white/20 ${
                  activeColor === color ? 'ring-2 ring-offset-1 ring-offset-neutral-900 ring-white' : ''
                }`}
                style={{ background: color }}
                aria-label={t('editor.textColor', { color })}
              />
            ))}
            <button
              onClick={() => editor.chain().focus().unsetColor().run()}
              className={`flex h-5 w-5 items-center justify-center rounded-full border border-white/20 text-[10px] text-white/70 ${
                !activeColor ? 'ring-2 ring-offset-1 ring-offset-neutral-900 ring-white' : ''
              }`}
              aria-label={t('editor.removeColor')}
            >
              <IconClose className="size-3" />
            </button>
            <span className="mx-1 h-4 w-px bg-white/15" />
            {/* Highlight swatches: squares, vs the round text-color dots before them. */}
            {HIGHLIGHT_COLORS.map((color) => (
              <button
                key={color}
                onClick={() => editor.chain().focus().toggleHighlight({ color }).run()}
                className={`h-5 w-5 rounded border border-white/20 ${
                  active.highlights.includes(color)
                    ? 'ring-2 ring-offset-1 ring-offset-neutral-900 ring-white'
                    : ''
                }`}
                style={{ background: color }}
                aria-label={t('editor.highlight', { color })}
              />
            ))}
          </div>
        </div>
        <div
          className={`col-start-1 row-start-1 flex flex-col justify-center gap-1 ${pageMotion(1).className}`}
          style={pageMotion(1).style}
        >
          {BLOCK_FORMAT_GROUPS.map((row) => (
            <div key={row[0].id} className="flex items-center gap-1">
              {row.map((format) => (
                <ToolbarButton
                  key={format.id}
                  label={format.label()}
                  active={active.blocks.includes(format.id)}
                  onClick={() => format.toggle(editor)}
                >
                  {BLOCK_GLYPHS[format.id]}
                </ToolbarButton>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="flex justify-center gap-0.5">
        {Array.from({ length: PAGE_COUNT }, (_, index) => (
          <button
            key={index}
            onClick={() => goTo(index)}
            aria-label={t('editor.toolbarPage', { index: index + 1 })}
            aria-current={page === index}
            className="flex h-2.5 items-center px-0.5"
          >
            <span className={`h-1 rounded-full transition-all duration-150 ${page === index ? 'w-3 bg-white/70' : 'w-1 bg-white/25 hover:bg-white/45'}`} />
          </button>
        ))}
      </div>
      {linkMenu !== 'closed' && (
        <div
          ref={linkMenuRef}
          className="absolute left-0 top-full z-20 mt-1 w-52 rounded-[var(--radius-md)] border border-white/15 bg-neutral-900 p-1 shadow-2xl"
        >
          {linkMenu === 'menu' ? (
            <div className="flex flex-col gap-0.5 text-xs text-white/85">
              <button
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-white/10"
                onClick={() => void applyLocalLink('file')}
              >
                <IconFile className="size-3.5 shrink-0" />
                {t('editor.linkToFile')}
              </button>
              <button
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-white/10"
                onClick={() => void applyLocalLink('folder')}
              >
                <IconFolder className="size-3.5 shrink-0" />
                {t('editor.linkToFolder')}
              </button>
              <button className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-white/10" onClick={openUrlInput}>
                <IconGlobe className="size-3.5 shrink-0" />
                {t('editor.webLink')}
              </button>
              {active.link && (
                <button
                  className="rounded px-2 py-1.5 text-left text-red-400 hover:bg-white/10"
                  onClick={removeLinks}
                >
                  {t('editor.removeLink')}
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1 p-1">
              <input
                autoFocus
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyWebLink()
                  if (e.key === 'Escape') setLinkMenu('closed')
                }}
                placeholder="https://..."
                spellCheck={false}
                className="min-w-0 flex-1 rounded border border-white/15 bg-transparent px-2 py-1 text-xs text-white outline-none focus:border-white/30"
              />
              <button
                onClick={applyWebLink}
                className="rounded bg-white/10 px-2 py-1 text-xs text-white/85 hover:bg-white/20"
              >
                OK
              </button>
            </div>
          )}
        </div>
      )}
    </BubbleMenu>
  )
}
