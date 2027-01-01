// Η δομή φακέλων του export:
//   <Περιοχή>/<Οδός>/{01.jpg… (πρωτότυπα), WATERMARK, WATERMARK/AGGELIA, INTERNET, INTERNET/AGGELIA}
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import type { Apartment } from '../shared/types.ts'
import { render, sanitize, type Edit } from '../shared/edit.ts'
import { applyBlur } from '../shared/retouch.ts'
import { photoNumber } from '../shared/order.ts'
import { placeWatermark, type Watermark } from '../shared/settings.ts'
import { fromPixels, sourcePixels } from './images.ts'

const LISTING = 'AGGELIA'
const hash = (value: unknown) => createHash('sha1').update(JSON.stringify(value)).digest('hex')

// Ό,τι από το διαμέρισμα επηρεάζει τις τελικές φωτογραφίες. Όχι το όνομα: αλλάζει όταν μπαίνει ο κωδικός.
export const contentKey = (a: Apartment) => hash([
  a.photos, a.photos.filter(p => a.noListing?.includes(p)),
  a.photos.map(p => a.edits?.[p] ?? null)
])

// Το τελικό JPEG μιας φωτογραφίας. `blur`: με ή χωρίς τις θολωμένες περιοχές.
export async function renderPhoto(
  raw: string, patches: string, edit: Edit, size: number, blur: boolean
): Promise<Buffer> {
  const ops = edit.retouch ?? []
  const source = await sourcePixels(raw, patches, ops, size)
  const out = render(blur ? applyBlur(source, ops, edit.blur) : source, edit)
  return fromPixels(out).removeAlpha().jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer()
}

interface Mark { file: string; logo: { width: number; height: number }; settings: Watermark }

async function addWatermark(image: Buffer, mark: Mark): Promise<Buffer> {
  const { width, height } = await sharp(image).metadata()
  const box = placeWatermark(width, height, mark.logo, mark.settings)
  const { data, info } = await sharp(mark.file).resize(box.w, box.h, { fit: 'fill' }).toColourspace('srgb')
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * mark.settings.opacity / 100)
  return sharp(image)
    .composite([{ input: data, raw: { width: info.width, height: info.height, channels: 4 }, left: box.x, top: box.y }])
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer()
}

// Το όνομα ενός πρωτοτύπου στον τελικό φάκελο: ο αριθμός της σειράς του.
export const numbered = (photo: string, index: number, total: number) =>
  photoNumber(index, total) + path.extname(photo).toLowerCase()

export async function buildOutput(
  apartment: Apartment,
  options: { outDir: string; raw(photo: string): string; patches(photo: string): string; watermark: Mark | null },
  progress: (done: number, total: number) => void
): Promise<string[]> {
  const { outDir: tmp, watermark } = options
  const rawFiles: string[] = []
  await fs.rm(tmp, { recursive: true, force: true })
  const roots = ['INTERNET', ...(watermark ? ['WATERMARK'] : [])]
  for (const dir of roots.map(r => path.join(r, LISTING))) await fs.mkdir(path.join(tmp, dir), { recursive: true })

  const { photos } = apartment
  const listed = photos.filter(p => !apartment.noListing?.includes(p))
  for (const [i, photo] of photos.entries()) {
    progress(i + 1, photos.length)
    const raw = options.raw(photo), patches = options.patches(photo)
    const number = photoNumber(i, photos.length)
    // Τα πρωτότυπα αντιγράφονται αυτούσια, με το όνομα της σειράς τους.
    const rawFile = numbered(photo, i, photos.length)
    rawFiles.push(rawFile)
    await fs.copyFile(raw, path.join(tmp, rawFile))

    const write = async (image: Buffer, ...target: string[]) => {
      await fs.writeFile(path.join(tmp, 'INTERNET', ...target), image)
      if (watermark) await fs.writeFile(path.join(tmp, 'WATERMARK', ...target), await addWatermark(image, watermark))
    }
    const edit = sanitize(apartment.edits?.[photo])
    const plain = await renderPhoto(raw, patches, edit, 100_000, false)
    await write(plain, number + '.jpg')

    // Στην Αγγελία: με blur, χωρίς όσες εξαιρέθηκαν και με συνεχόμενη αρίθμηση.
    const at = listed.indexOf(photo)
    if (at < 0) continue
    const blurred = edit.retouch?.some(o => o.kind !== 'remove')
    await write(blurred ? await renderPhoto(raw, patches, edit, 100_000, true) : plain,
      LISTING, photoNumber(at, listed.length) + '.jpg')
  }

  return rawFiles
}

// Όνομα φακέλου που δέχονται και τα Windows και το macOS.
export function folderName(text: string): string {
  const name = text.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').trim()
  if (!name) return '_'
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? name + '_' : name
}
