import type { JSONContent } from '@tiptap/core'

/**
 * ProseMirror JSON -> Markdown, for the "Export as Markdown" action.
 *
 * Hand-written rather than pulled from prosemirror-markdown: the note schema
 * carries nodes that library doesn't know (task lists, details/toggles,
 * tables, local links), and the app ships no Markdown dependency. GitHub
 * flavour: task lists as `- [ ]`, tables as pipe rows, toggles kept as HTML
 * <details> (there is no Markdown for them).
 */

/**
 * Maps an image's stored `src` to the one written in the file. The desktop
 * export uses it to point `aeronotes-image://` sources (meaningless outside
 * the app) at copies saved next to the Markdown file.
 */
export type ImageSrcMapper = (src: string) => string

const MARK_WRAPPERS: Record<string, string> = {
  bold: '**',
  italic: '*',
  strike: '~~',
  code: '`'
}

function serializeImage(node: JSONContent, mapImageSrc: ImageSrcMapper): string {
  const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : ''
  const src = typeof node.attrs?.src === 'string' ? mapImageSrc(node.attrs.src) : ''
  return `![${alt}](${src})`
}

/** Inline content of a node: text with its marks, images, note links. */
function serializeInline(nodes: JSONContent[] | undefined, mapImageSrc: ImageSrcMapper): string {
  if (!nodes) return ''
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '  \n'
      if (node.type === 'image') return serializeImage(node, mapImageSrc)
      // Note link: keep the wiki syntax it was typed with.
      if (node.type === 'noteLink') return `[[${node.attrs?.title ?? ''}]]`
      if (!node.text) return ''

      let text = node.text
      for (const mark of node.marks ?? []) {
        const wrapper = MARK_WRAPPERS[mark.type]
        if (wrapper) {
          text = `${wrapper}${text}${wrapper}`
        } else if (mark.type === 'link') {
          text = `[${text}](${mark.attrs?.href ?? ''})`
        } else if (mark.type === 'localLink') {
          text = `[${text}](${mark.attrs?.path ?? ''})`
        }
        // highlight / textStyle colors have no Markdown equivalent: dropped.
      }
      return text
    })
    .join('')
}

function serializeListItems(
  node: JSONContent,
  indent: string,
  bullet: (index: number) => string,
  mapImageSrc: ImageSrcMapper
): string {
  return (node.content ?? [])
    .map((item, index) => {
      const marker = bullet(index)
      const body = serializeBlocks(item.content, `${indent}${' '.repeat(marker.length)}`, mapImageSrc)
      // The marker replaces the indent of the item's FIRST line only.
      return `${indent}${marker}${body.trimStart()}`
    })
    .join('')
}

function serializeTable(node: JSONContent, mapImageSrc: ImageSrcMapper): string {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => serializeBlocks(cell.content, '', mapImageSrc).trim().replace(/\n+/g, ' '))
  )
  if (rows.length === 0) return ''
  const [header, ...body] = rows
  const separator = header.map(() => '---')
  return [header, separator, ...body].map((cells) => `| ${cells.join(' | ')} |`).join('\n') + '\n\n'
}

/** Block-level content. `indent` prefixes every line (list nesting). */
function serializeBlocks(nodes: JSONContent[] | undefined, indent: string, mapImageSrc: ImageSrcMapper): string {
  if (!nodes) return ''

  return nodes
    .map((node) => {
      switch (node.type) {
        case 'paragraph':
          return `${indent}${serializeInline(node.content, mapImageSrc)}\n\n`
        case 'heading':
          return `${indent}${'#'.repeat(Number(node.attrs?.level ?? 1))} ${serializeInline(node.content, mapImageSrc)}\n\n`
        case 'bulletList':
          return serializeListItems(node, indent, () => '- ', mapImageSrc)
        case 'orderedList':
        case 'alphaOrderedList': {
          const start = Number(node.attrs?.start ?? 1)
          return serializeListItems(node, indent, (index) => `${start + index}. `, mapImageSrc)
        }
        case 'listItem':
          return serializeBlocks(node.content, indent, mapImageSrc)
        case 'taskList':
          return (node.content ?? [])
            .map((item) => {
              const box = item.attrs?.checked ? '[x]' : '[ ]'
              const body = serializeBlocks(item.content, `${indent}    `, mapImageSrc)
              return `${indent}- ${box} ${body.trimStart()}`
            })
            .join('')
        case 'blockquote':
          return serializeBlocks(node.content, indent, mapImageSrc)
            .trimEnd()
            .split('\n')
            .map((line) => `> ${line}`)
            .join('\n') + '\n\n'
        case 'codeBlock':
          return `${indent}\`\`\`${node.attrs?.language ?? ''}\n${serializeInline(node.content, mapImageSrc)}\n\`\`\`\n\n`
        // The note schema keeps images as blocks, not inline.
        case 'image':
          return `${indent}${serializeImage(node, mapImageSrc)}\n\n`
        case 'horizontalRule':
          return `${indent}---\n\n`
        case 'details': {
          // <summary> is the first child, the body the second.
          const [summary, body] = node.content ?? []
          return `<details>\n<summary>${serializeInline(summary?.content, mapImageSrc)}</summary>\n\n${serializeBlocks(body?.content, indent, mapImageSrc)}</details>\n\n`
        }
        case 'table':
          return serializeTable(node, mapImageSrc)
        default:
          // Unknown wrapper: keep whatever text it holds rather than lose it.
          return node.content ? serializeBlocks(node.content, indent, mapImageSrc) : ''
      }
    })
    .join('')
}

/**
 * A whole note as a Markdown document, its title as the H1. Image sources are
 * written as stored unless {@link ImageSrcMapper | imageSrc} rewrites them.
 */
export function noteToMarkdown(
  title: string,
  content: JSONContent | undefined,
  imageSrc: ImageSrcMapper = (src) => src
): string {
  const body = serializeBlocks(content?.content, '', imageSrc).replace(/\n{3,}/g, '\n\n').trimEnd()
  return `# ${title}\n\n${body}\n`
}
