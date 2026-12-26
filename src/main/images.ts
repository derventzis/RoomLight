import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import type { Pixels } from '../shared/edit.ts'
import { bounds, rasterize, type Op } from '../shared/retouch.ts'
import { inpaint } from '../shared/inpaint.ts'

// RGBA σε sRGB, με σωστό προσανατολισμό και μεγάλη πλευρά έως `size`.
export async function loadPixels(file: string, size: number): Promise<Pixels> {
  const { data, info } = await sharp(file).rotate().resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' }).toColourspace('srgb').ensureAlpha()
    .raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

export const fromPixels = (p: Pixels) =>
  sharp(Buffer.from(p.data.buffer, p.data.byteOffset, p.data.byteLength),
    { raw: { width: p.width, height: p.height, channels: 4 } })

// Η φωτογραφία με τις αφαιρέσεις εφαρμοσμένες. Υπολογίζονται σε πλήρη ανάλυση μία φορά και
// φυλάγονται ως μικρά κομμάτια, ώστε προεπισκόπηση, μικρογραφία και export να δείχνουν το ίδιο.
export async function sourcePixels(source: string, patches: string, ops: Op[], size: number): Promise<Pixels> {
  const removes = ops.filter(o => o.kind === 'remove')
  if (!removes.length) return loadPixels(source, size)
  const full = await loadPixels(source, 100_000)
  const { data, width, height } = full
  for (let i = 0; i < removes.length; i++) {
    const op = removes[i]
    const margin = Math.round(Math.max(60, op.r * Math.max(width, height) * 6))
    const rect = bounds(op, width, height, margin)
    if (!rect) continue
    const { x, y, w, h } = rect
    const file = path.join(patches, createHash('sha1').update(JSON.stringify(removes.slice(0, i + 1))).digest('hex') + '.png')
    let patch: Uint8Array
    try {
      patch = await sharp(await fs.readFile(file)).ensureAlpha().raw().toBuffer()
    } catch {
      const region = new Uint8Array(w * h * 4)
      for (let row = 0; row < h; row++) {
        const at = ((y + row) * width + x) * 4
        region.set(data.subarray(at, at + w * 4), row * w * 4)
      }
      const mask = new Uint8Array(w * h)
      rasterize(op, width, height, rect, mask)
      inpaint(region, w, h, mask)
      await fs.mkdir(patches, { recursive: true })
      await fromPixels({ data: region, width: w, height: h }).png().toFile(file)
      patch = region
    }
    for (let row = 0; row < h; row++) data.set(patch.subarray(row * w * 4, (row + 1) * w * 4), ((y + row) * width + x) * 4)
  }
  const { data: small, info } = await fromPixels(full)
    .resize(size, size, { fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true })
  return { data: small, width: info.width, height: info.height }
}
