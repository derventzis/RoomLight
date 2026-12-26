// Blur & Remove. Οι συντεταγμένες είναι πάνω στην αρχική φωτογραφία (0..1), ώστε οι περιοχές να μένουν
// στη θέση τους ακόμη κι αν αλλάξει μετά το crop ή το ίσιωμα.
import type { Pixels } from './edit.ts'

export interface Point { x: number; y: number }
export interface Op {
  kind: 'brush' | 'polygon' | 'remove'
  points: Point[]
  r: number // ακτίνα πινέλου ως ποσοστό της μεγάλης πλευράς (0 στο πολύγωνο)
}

export const MAX_RADIUS = 0.1
// Ένταση blur 1..10. Η ακτίνα είναι ποσοστό της μεγάλης πλευράς: 0,6% ανά βαθμίδα.
export const DEFAULT_BLUR = 4
export const MAX_BLUR = 10
const BLUR_STEP = 0.006

export function sanitizeOps(ops: unknown): Op[] {
  if (!Array.isArray(ops)) return []
  const num = (v: unknown, lo: number, hi: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0
  const out: Op[] = []
  for (const op of ops.slice(0, 300)) {
    if (!['brush', 'polygon', 'remove'].includes(op?.kind) || !Array.isArray(op.points)) continue
    const points = op.points.slice(0, 3000).map((p: Point) => ({ x: num(p?.x, -0.2, 1.2), y: num(p?.y, -0.2, 1.2) }))
    if (points.length < (op.kind === 'polygon' ? 3 : 1)) continue
    out.push({ kind: op.kind, points, r: op.kind === 'polygon' ? 0 : num(op.r, 0.001, MAX_RADIUS) })
  }
  return out
}

// Κρατάει μόνο τα σημεία που χρειάζονται, ώστε η γραμμή να μην ξεφεύγει πάνω από `tolerance` pixel (Ramer–Douglas–Peucker).
export function simplify(points: Point[], width: number, height: number, tolerance: number): Point[] {
  const keep = new Set([0, points.length - 1])
  const parts = [[0, points.length - 1]]
  while (parts.length) {
    const [from, to] = parts.pop()!
    const a = points[from], dx = (points[to].x - a.x) * width, dy = (points[to].y - a.y) * height
    const len = dx * dx + dy * dy
    let far = tolerance, at = 0
    for (let i = from + 1; i < to; i++) {
      const x = (points[i].x - a.x) * width, y = (points[i].y - a.y) * height
      const t = len ? Math.min(1, Math.max(0, (x * dx + y * dy) / len)) : 0
      const d = Math.hypot(x - t * dx, y - t * dy)
      if (d > far) { far = d; at = i }
    }
    if (at) { keep.add(at); parts.push([from, at], [at, to]) }
  }
  return points.filter((_, i) => keep.has(i))
}

interface Rect { x: number; y: number; w: number; h: number }

// Ορθογώνιο γύρω από την περιοχή, με περιθώριο `pad` pixel, μέσα στην εικόνα. null αν είναι όλη έξω.
export function bounds(op: Op, width: number, height: number, pad = 0): Rect | null {
  const reach = op.r * Math.max(width, height) + pad
  const xs = op.points.map(p => p.x * width), ys = op.points.map(p => p.y * height)
  const x = Math.max(0, Math.floor(Math.min(...xs) - reach)), y = Math.max(0, Math.floor(Math.min(...ys) - reach))
  const w = Math.min(width, Math.ceil(Math.max(...xs) + reach) + 1) - x
  const h = Math.min(height, Math.ceil(Math.max(...ys) + reach) + 1) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

// Σημειώνει με 1 τα pixel της περιοχής μέσα στο `rect`.
export function rasterize(op: Op, width: number, height: number, rect: Rect, mask: Uint8Array) {
  const pts = op.points.map(p => ({ x: p.x * width - rect.x, y: p.y * height - rect.y }))
  if (op.kind === 'polygon') {
    for (let row = 0; row < rect.h; row++) {
      const y = row + 0.5, cuts: { x: number; turn: number }[] = []
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length]
        if ((a.y > y) !== (b.y > y)) cuts.push({ x: a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x), turn: b.y > a.y ? 1 : -1 })
      })
      cuts.sort((a, b) => a.x - b.x)
      // Μέσα είναι ό,τι κυκλώνει η γραμμή, ακόμη κι αν τέμνει τον εαυτό της. Αλλιώς μένουν τρύπες χωρίς blur.
      for (let i = 0, turns = 0; i + 1 < cuts.length; i++) {
        turns += cuts[i].turn
        if (!turns) continue
        const from = Math.max(0, Math.round(cuts[i].x)), to = Math.min(rect.w, Math.round(cuts[i + 1].x))
        if (to > from) mask.fill(1, row * rect.w + from, row * rect.w + to)
      }
    }
    return
  }
  const r = Math.max(0.75, op.r * Math.max(width, height))
  for (let i = 0; i < Math.max(1, pts.length - 1); i++) {
    const a = pts[i], b = pts[i + 1] ?? a
    const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - r)); y <= Math.min(rect.h - 1, Math.max(a.y, b.y) + r); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - r)); x <= Math.min(rect.w - 1, Math.max(a.x, b.x) + r); x++) {
        const t = len ? Math.min(1, Math.max(0, ((x + 0.5 - a.x) * dx + (y + 0.5 - a.y) * dy) / len)) : 0
        if ((x + 0.5 - a.x - t * dx) ** 2 + (y + 0.5 - a.y - t * dy) ** 2 <= r * r) mask[y * rect.w + x] = 1
      }
    }
  }
}

// Κινητός μέσος όρος σε γραμμές ή στήλες, με επανάληψη των ακραίων τιμών.
function boxPass(src: Float32Array, dst: Float32Array, count: number, length: number, step: number, line: number, r: number) {
  for (let i = 0; i < count; i++) {
    const at = (j: number) => src[i * line + Math.min(length - 1, Math.max(0, j)) * step]
    let sum = 0
    for (let j = -r; j <= r; j++) sum += at(j)
    for (let j = 0; j < length; j++) {
      dst[i * line + j * step] = sum / (2 * r + 1)
      sum += at(j + r + 1) - at(j - r)
    }
  }
}

function boxBlur(plane: Float32Array, w: number, h: number, r: number, passes: number) {
  const tmp = new Float32Array(plane.length)
  for (let p = 0; p < passes; p++) {
    boxPass(plane, tmp, h, w, 1, w, r)
    boxPass(tmp, plane, w, h, w, 1, r)
  }
}

// Θολώνει όλες τις περιοχές blur. Η ένταση ακολουθεί το μέγεθος της εικόνας,
// ώστε η προεπισκόπηση να δείχνει το ίδιο με το τελικό αρχείο.
export function applyBlur(src: Pixels, ops: Op[], strength = DEFAULT_BLUR): Pixels {
  const { width, height } = src
  const radius = Math.max(1, Math.round(Math.max(width, height) * BLUR_STEP * strength))
  const feather = Math.max(1, radius >> 2)
  const areas = ops.filter(o => o.kind !== 'remove')
  if (!areas.length) return src
  const out = new Uint8ClampedArray(src.data)
  for (const op of areas) {
    const rect = bounds(op, width, height, radius * 3)
    if (!rect) continue
    const { x, y, w, h } = rect
    const mask = new Uint8Array(w * h)
    rasterize(op, width, height, rect, mask)
    const soft = Float32Array.from(mask)
    boxBlur(soft, w, h, feather, 1)
    for (let ch = 0; ch < 3; ch++) {
      const plane = new Float32Array(w * h)
      for (let row = 0; row < h; row++)
        for (let col = 0; col < w; col++) plane[row * w + col] = src.data[((y + row) * width + x + col) * 4 + ch]
      boxBlur(plane, w, h, radius, 3)
      for (let i = 0; i < plane.length; i++) {
        // Η μαλακή άκρη απλώνεται προς τα έξω: μέσα στην περιοχή το θόλωμα είναι πλήρες.
        const alpha = mask[i] ? 1 : Math.min(1, 2 * soft[i])
        if (!alpha) continue
        const o = ((y + (i / w | 0)) * width + x + i % w) * 4 + ch
        out[o] += (plane[i] - out[o]) * alpha
      }
    }
  }
  return { data: out, width, height }
}
