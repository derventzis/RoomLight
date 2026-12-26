// Η επεξεργασία Light & Crop. Ο ίδιος κώδικας τρέχει στην προεπισκόπηση και στο τελικό αρχείο,
// ώστε ό,τι βλέπει ο χρήστης να είναι ακριβώς ό,τι θα βγει στο export.

import { DEFAULT_BLUR, MAX_BLUR, sanitizeOps, type Op, type Point } from './retouch.ts'

export interface Crop { x: number; y: number; w: number; h: number } // 0..1 πάνω στο ισιωμένο κάδρο

export interface Edit {
  brightness: number // -100..100
  contrast: number
  highlights: number
  shadows: number
  straighten: number // μοίρες, θετικό = δεξιόστροφα
  lens: number // -100..100, θετικό = διόρθωση ευρυγώνιου
  crop: Crop | null
  blur?: number // ένταση blur αυτής της φωτογραφίας (λείπει = προεπιλογή)
  retouch?: Op[] // Blur & Remove. Προαιρετικό, ώστε η «Επαναφορά» του Light & Crop να μην το σβήνει.
}

export interface Pixels { data: Uint8Array | Uint8ClampedArray; width: number; height: number } // RGBA

export const NEUTRAL: Edit = { brightness: 0, contrast: 0, highlights: 0, shadows: 0, straighten: 0, lens: 0, crop: null }
export type Light = Pick<Edit, 'brightness' | 'contrast' | 'highlights' | 'shadows'>
// Μόνο το φως αντιγράφεται σε άλλες φωτογραφίες: ίσιωμα, crop και blur είναι της καθεμιάς.
export const lightOf = ({ brightness, contrast, highlights, shadows }: Edit): Light => ({ brightness, contrast, highlights, shadows })
export const MAX_STRAIGHTEN = 15
export const AUTO_LENS = 30
export const MIN_CROP = 0.05

const clamp = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0

export function sanitize(edit: Partial<Edit> | null | undefined): Edit {
  const e = edit ?? {}
  let crop: Crop | null = null
  if (e.crop) {
    const w = clamp(e.crop.w, MIN_CROP, 1) || 1, h = clamp(e.crop.h, MIN_CROP, 1) || 1
    const x = clamp(e.crop.x, 0, 1 - w), y = clamp(e.crop.y, 0, 1 - h)
    if (w < 0.999 || h < 0.999) crop = { x, y, w, h }
  }
  const retouch = sanitizeOps(e.retouch)
  const blur = e.blur === undefined ? DEFAULT_BLUR : Math.round(clamp(e.blur, 1, MAX_BLUR))
  return {
    ...(blur !== DEFAULT_BLUR ? { blur } : {}),
    ...(retouch.length ? { retouch } : {}),
    brightness: clamp(e.brightness, -100, 100),
    contrast: clamp(e.contrast, -100, 100),
    highlights: clamp(e.highlights, -100, 100),
    shadows: clamp(e.shadows, -100, 100),
    straighten: clamp(e.straighten, -MAX_STRAIGHTEN, MAX_STRAIGHTEN),
    lens: clamp(e.lens, -100, 100),
    crop
  }
}

export const isNeutral = (e: Edit) =>
  !e.brightness && !e.contrast && !e.highlights && !e.shadows && !e.straighten && !e.lens && !e.crop && !e.retouch?.length && e.blur === undefined

export function toneLut(e: Edit): Uint8ClampedArray {
  const gamma = 2 ** (-e.brightness / 100)
  const c = e.contrast / 100
  const lut = new Uint8ClampedArray(256)
  for (let i = 0; i < 256; i++) {
    let v = (i / 255) ** gamma
    // Καμπύλες που αγγίζουν κυρίως τα σκοτεινά ή τα φωτεινά σημεία. Το μαύρο και το λευκό μένουν.
    v += 0.14 * 6.75 * (e.shadows / 100 * v * (1 - v) ** 2 + e.highlights / 100 * v ** 2 * (1 - v))
    const target = c > 0 ? v * v * (3 - 2 * v) : 0.5 + (v - 0.5) * 0.6
    v += Math.abs(c) * (target - v)
    lut[i] = v * 255
  }
  return lut
}

export function cropPixels(crop: Crop | null, width: number, height: number) {
  const c = crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const w = Math.max(1, Math.round(c.w * width)), h = Math.max(1, Math.round(c.h * height))
  return { x: Math.min(Math.round(c.x * width), width - w), y: Math.min(Math.round(c.y * height), height - h), w, h }
}

// Αντιστοίχιση pixel του ισιωμένου κάδρου <-> pixel της αρχικής εικόνας.
function geometry(edit: Edit, W: number, H: number) {
  const theta = edit.straighten * Math.PI / 180
  const cos = Math.cos(theta), sin = Math.sin(theta)
  // Μεγέθυνση ώστε να μη μένουν κενές γωνίες μετά το ίσιωμα.
  const zoom = Math.cos(Math.abs(theta)) + Math.sin(Math.abs(theta)) * Math.max(W / H, H / W)
  // Ακτινική διόρθωση φακού, με κλίμακα ώστε να μη δειγματοληπτούμε έξω από την εικόνα.
  const k = -edit.lens / 100 * 0.2
  const half2 = (W * W + H * H) / 4
  const fit = 1 / (1 + k * (k < 0 ? (Math.min(W, H) / 2) ** 2 / half2 : 1))
  const cx = (W - 1) / 2, cy = (H - 1) / 2
  const out = { x: 0, y: 0 }

  return {
    warp: edit.straighten !== 0 || edit.lens !== 0,
    toSource(px: number, py: number) {
      const dx = px - cx, dy = py - cy
      let x = (cos * dx + sin * dy) / zoom, y = (cos * dy - sin * dx) / zoom
      if (k) {
        const f = (1 + k * (x * x + y * y) / half2) * fit
        x *= f; y *= f
      }
      out.x = x + cx; out.y = y + cy
      return out
    },
    fromSource(sx: number, sy: number) {
      let x = sx - cx, y = sy - cy
      if (k) {
        const tx = x, ty = y
        for (let i = 0; i < 12; i++) {
          const f = (1 + k * (x * x + y * y) / half2) * fit
          x = tx / f; y = ty / f
        }
      }
      return { x: (cos * x - sin * y) * zoom + cx, y: (sin * x + cos * y) * zoom + cy }
    }
  }
}

// Σημείο της προβολής (0..1 πάνω στο αποτέλεσμα) -> σημείο της αρχικής φωτογραφίας (0..1), και αντίστροφα.
export function viewToSource(edit: Edit, W: number, H: number, p: Point): Point {
  const area = cropPixels(edit.crop, W, H)
  const s = geometry(edit, W, H).toSource(area.x + p.x * area.w - 0.5, area.y + p.y * area.h - 0.5)
  return { x: (s.x + 0.5) / W, y: (s.y + 0.5) / H }
}

export function sourceToView(edit: Edit, W: number, H: number, p: Point): Point {
  const area = cropPixels(edit.crop, W, H)
  const f = geometry(edit, W, H).fromSource(p.x * W - 0.5, p.y * H - 0.5)
  return { x: (f.x + 0.5 - area.x) / area.w, y: (f.y + 0.5 - area.y) / area.h }
}

export function render(src: Pixels, edit: Edit): { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
  const { width: W, height: H, data } = src
  const area = cropPixels(edit.crop, W, H)
  const out = new Uint8ClampedArray(area.w * area.h * 4)
  const lut = toneLut(edit)
  const { warp, toSource } = geometry(edit, W, H)

  let o = 0
  for (let row = 0; row < area.h; row++) {
    for (let col = 0; col < area.w; col++, o += 4) {
      const px = area.x + col, py = area.y + row
      if (!warp) {
        const i = (py * W + px) * 4
        out[o] = lut[data[i]]; out[o + 1] = lut[data[i + 1]]; out[o + 2] = lut[data[i + 2]]; out[o + 3] = 255
        continue
      }
      const p = toSource(px, py)
      const sx = Math.min(W - 1, Math.max(0, p.x)), sy = Math.min(H - 1, Math.max(0, p.y))
      const x0 = sx | 0, y0 = sy | 0, tx = sx - x0, ty = sy - y0
      const i00 = (y0 * W + x0) * 4
      const i10 = x0 < W - 1 ? i00 + 4 : i00
      const down = y0 < H - 1 ? W * 4 : 0
      const i01 = i00 + down, i11 = i10 + down
      for (let ch = 0; ch < 3; ch++) {
        const top = data[i00 + ch] + (data[i10 + ch] - data[i00 + ch]) * tx
        const bottom = data[i01 + ch] + (data[i11 + ch] - data[i01 + ch]) * tx
        out[o + ch] = lut[(top + (bottom - top) * ty + 0.5) | 0]
      }
      out[o + 3] = 255
    }
  }
  return { data: out, width: area.w, height: area.h }
}

// --- Πλαίσιο crop ---

// Το μεγαλύτερο κεντραρισμένο πλαίσιο με λόγο πλευρών `ratio` (σε pixel).
export function centeredCrop(ratio: number, width: number, height: number): Crop {
  const n = ratio * height / width // λόγος σε κανονικοποιημένες συντεταγμένες
  const w = Math.min(1, n), h = Math.min(1, 1 / n)
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }
}

export type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

// Νέο πλαίσιο αφού ο χρήστης σύρει μια λαβή κατά (dx, dy). `n` = κλειδωμένος κανονικοποιημένος λόγος w/h.
export function dragCrop(start: Crop, handle: Handle, dx: number, dy: number, n: number | null): Crop {
  const limit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  if (handle === 'move')
    return { ...start, x: limit(start.x + dx, 0, 1 - start.w), y: limit(start.y + dy, 0, 1 - start.h) }

  let left = start.x, top = start.y, right = start.x + start.w, bottom = start.y + start.h
  const west = handle.includes('w'), north = handle.includes('n')
  if (west) left = limit(left + dx, 0, right - MIN_CROP)
  if (handle.includes('e')) right = limit(right + dx, left + MIN_CROP, 1)
  if (north) top = limit(top + dy, 0, bottom - MIN_CROP)
  if (handle.includes('s')) bottom = limit(bottom + dy, top + MIN_CROP, 1)
  if (n === null || handle.length < 2) return { x: left, y: top, w: right - left, h: bottom - top }

  // Με κλειδωμένη αναλογία, η απέναντι γωνία μένει σταθερή.
  const maxW = west ? right : 1 - left, maxH = north ? bottom : 1 - top
  const w = Math.min(Math.max(right - left, (bottom - top) * n, MIN_CROP, MIN_CROP * n), maxW, maxH * n)
  const h = w / n
  return { x: west ? right - w : left, y: north ? bottom - h : top, w, h }
}
