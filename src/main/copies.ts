import { promises as fs } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { copyBox, nextNumber, MAX_CROP_PERCENT, MAX_TOTAL, MIN_CROP_PERCENT } from '../shared/copies.ts'
import { rename, remove } from './folders.ts'

// Γράφει «<αριθμός>_exported.jpg» δίπλα στις φωτογραφίες. Κανένα αρχείο που υπάρχει δεν αλλάζει.
export async function makeCopies(sources: string[], total: number, percent: number, progress: (text: string) => void): Promise<string[]> {
  if (!sources.length) throw new Error('Choose photos first.')
  const dir = path.dirname(sources[0])
  if (sources.some(s => path.dirname(s) !== dir)) throw new Error('Choose photos from one folder only.')
  if (!Number.isInteger(total) || total <= sources.length || total > MAX_TOTAL)
    throw new Error(`The total must be from ${sources.length + 1} to ${MAX_TOTAL}.`)
  if (!(percent >= MIN_CROP_PERCENT && percent <= MAX_CROP_PERCENT))
    throw new Error(`The crop must be from ${MIN_CROP_PERCENT}% to ${MAX_CROP_PERCENT}%.`)

  // Διαβάζονται όλες πριν γραφτεί οτιδήποτε, για να μη μείνει μισή δουλειά από μία χαλασμένη.
  const photos = await Promise.all([...sources].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(async file => {
    try {
      const { autoOrient } = await sharp(file).metadata()
      return { file, ...autoOrient }
    } catch { throw new Error(`Could not read: ${path.basename(file)}`) }
  }))

  const first = nextNumber(await fs.readdir(dir))
  const needed = total - photos.length
  const made: string[] = []
  for (let i = 0; i < needed; i++) {
    progress(`Photo ${i + 1} of ${needed}`)
    const { file, width, height } = photos[i % photos.length]
    const target = path.join(dir, `${String(first + i).padStart(2, '0')}_exported.jpg`)
    const part = path.join(dir, `.${path.basename(target)}.part`)
    try {
      await sharp(file).rotate().extract(copyBox(width, height, percent, Math.floor(i / photos.length) + 1))
        .flatten({ background: '#ffffff' }).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toFile(part)
      await rename(part, target)
    } catch (e) { await remove(part); throw e }
    made.push(target)
  }
  return made
}
