import { join, resolve, sep } from 'path'
import { pathToFileURL } from 'url'
import { app, net, protocol } from 'electron'

export const IMAGE_PROTOCOL = 'aeronotes-image'
/** How a stored image's `src` starts in note content. */
export const IMAGE_URL_PREFIX = `${IMAGE_PROTOCOL}://`

export function getImagesDir(): string {
  return join(app.getPath('userData'), 'images')
}

/**
 * Every name this protocol ever serves is one we generated ourselves:
 * `<uuid>.<ext>` (see `imageHandlers`, and `syncEngine` which reuses the same
 * names when pulling images from Drive).
 */
const IMAGE_FILE_NAME = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.[a-zA-Z0-9]{1,8}$/

/**
 * Absolute path of a stored image, or null when `name` is not one we could
 * have written. The name comes straight out of a note's image `src`, and note
 * content is not all locally authored: it also arrives from Google Drive, i.e.
 * from another machine. Unchecked, `..%2F..%2F…` walks out of the images
 * directory and reaches any file on disk.
 */
export function resolveImageFile(name: string): string | null {
  const imagesDir = getImagesDir()
  const filePath = join(imagesDir, name)
  // Two independent checks: the name must be one we could have written, and
  // the resolved path must still sit inside the images directory (which also
  // rules out anything the path layer normalizes differently than we expect).
  const insideImagesDir = resolve(filePath).startsWith(resolve(imagesDir) + sep)
  return IMAGE_FILE_NAME.test(name) && insideImagesDir ? filePath : null
}

export function registerImageProtocol(): void {
  protocol.handle(IMAGE_PROTOCOL, (request) => {
    const filePath = resolveImageFile(decodeURIComponent(request.url.replace(IMAGE_URL_PREFIX, '')))
    if (!filePath) return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(filePath).toString())
  })
}
