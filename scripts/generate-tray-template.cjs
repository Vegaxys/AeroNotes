// Draws the macOS menu bar icon: the app's « note » icon (IconNote in
// src/renderer/src/icons.tsx, Vega style: 24-unit grid, 2-unit round stroke)
// in black on transparent. The file names end in « Template », which tells
// macOS to recolor it for a light or dark menu bar; the colored tray icon used
// on Windows would look out of place there.
//
// Run: node scripts/generate-tray-template.cjs
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

/** IconNote's strokes, as polylines in its 24-unit grid (curves sampled). */
function iconStrokes() {
  const cubic = (p0, p1, p2, p3, steps = 8) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps
      const u = 1 - t
      return [
        u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
        u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
      ]
    })
  const outline = [
    [13, 21],
    [7, 21],
    ...cubic([7, 21], [5.9, 21], [5, 20.1], [5, 19]),
    [5, 5],
    ...cubic([5, 5], [5, 3.9], [5.9, 3], [7, 3]),
    [17, 3],
    ...cubic([17, 3], [18.1, 3], [19, 3.9], [19, 5]),
    [19, 15],
    [13, 21]
  ]
  const fold = [[13, 21], [13, 17], ...cubic([13, 17], [13, 15.9], [13.9, 15], [15, 15]), [19, 15]]
  return [outline, fold, [[9, 8], [15, 8]], [[9, 11.5], [12.5, 11.5]]]
}

function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax
  const dy = by - ay
  const length = dx * dx + dy * dy
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length))
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

/** Black ink, its coverage in the alpha channel (4 × 4 supersampling). */
function render(size) {
  const strokes = iconStrokes()
  const scale = size / 24
  const halfWidth = 1 // the 2-unit stroke
  const samples = 4
  const raw = Buffer.alloc(size * (1 + size * 4))
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4)
    for (let x = 0; x < size; x++) {
      let hits = 0
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const ux = (x + (sx + 0.5) / samples) / scale
          const uy = (y + (sy + 0.5) / samples) / scale
          const inked = strokes.some((line) =>
            line.slice(1).some((point, i) => distanceToSegment(ux, uy, line[i], point) <= halfWidth)
          )
          if (inked) hits++
        }
      }
      raw[row + 1 + x * 4 + 3] = Math.round((255 * hits) / (samples * samples))
    }
  }
  return png(size, raw)
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const head = Buffer.alloc(4)
  head.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([head, body, crc])
}

function png(size, raw) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

for (const [name, size] of [
  ['trayTemplate.png', 18],
  ['trayTemplate@2x.png', 36]
]) {
  const file = path.join(__dirname, '..', 'resources', name)
  fs.writeFileSync(file, render(size))
  console.log(`wrote resources/${name} (${size}x${size})`)
}
