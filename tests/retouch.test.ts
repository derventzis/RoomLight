import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NEUTRAL, isNeutral, sanitize, sourceToView, viewToSource, type Pixels } from '../src/shared/edit.ts'
import { applyBlur, bounds, rasterize, simplify, type Op } from '../src/shared/retouch.ts'
import { inpaint } from '../src/shared/inpaint.ts'

function image(width: number, height: number, shade: (x: number, y: number) => number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([shade(x, y), shade(x, y), shade(x, y), 255], (y * width + x) * 4)
  return { data, width, height }
}

test('τα σημεία μένουν στη θέση τους με ίσιωμα, φακό και crop', () => {
  const edit = { ...NEUTRAL, straighten: -7, lens: 60, crop: { x: 0.1, y: 0.2, w: 0.7, h: 0.6 } }
  for (const p of [{ x: 0.05, y: 0.05 }, { x: 0.5, y: 0.5 }, { x: 0.93, y: 0.7 }]) {
    const back = sourceToView(edit, 1280, 960, viewToSource(edit, 1280, 960, p))
    assert.ok(Math.hypot(back.x - p.x, back.y - p.y) < 1e-4)
  }
})

test('το blur θολώνει μόνο την περιοχή', () => {
  const src = image(200, 200, (x, y) => (x + y) % 2 * 255)
  const op: Op = { kind: 'polygon', r: 0, points: [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.75, y: 0.75 }, { x: 0.25, y: 0.75 }] }
  const out = applyBlur(src, [op])
  const at = (p: Pixels, x: number, y: number) => p.data[(y * 200 + x) * 4]
  for (const [x, y] of [[50, 50], [100, 100], [149, 149]]) assert.ok(Math.abs(at(out, x, y) - 127) < 40)
  assert.equal(at(out, 10, 10), at(src, 10, 10))
  assert.equal(at(out, 180, 100), at(src, 180, 100))
  assert.equal(at(src, 100, 100), 0, 'η πηγή δεν αλλάζει')
})

test('η αφαίρεση συνεχίζει το φόντο πάνω από το αντικείμενο', () => {
  const wall = (x: number) => (x % 16 < 8 ? 190 : 150)
  const src = image(160, 120, (x, y) => (x >= 70 && x < 90 && y >= 50 && y < 70 ? 10 : wall(x)))
  const op: Op = { kind: 'remove', r: 0.11, points: [{ x: 0.5, y: 0.5 }] }
  const rect = bounds(op, 160, 120, 100)!
  assert.deepEqual(rect, { x: 0, y: 0, w: 160, h: 120 })
  const mask = new Uint8Array(160 * 120)
  rasterize(op, 160, 120, rect, mask)
  assert.ok(inpaint(src.data, 160, 120, mask))
  let error = 0, n = 0
  mask.forEach((m, i) => { if (m) { error += Math.abs(src.data[i * 4] - wall(i % 160)); n++ } })
  assert.ok(error / n < 8, `μέσο σφάλμα ${error / n}`)
})

test('η επαναφορά του Light & Crop δεν σβήνει blur και αφαιρέσεις', () => {
  const retouch: Op[] = [{ kind: 'brush', r: 0.02, points: [{ x: 0.5, y: 0.5 }] }]
  const edit = sanitize({ ...sanitize({ brightness: 20, retouch }), ...NEUTRAL })
  assert.deepEqual(edit.retouch, retouch)
  assert.equal(isNeutral(edit), false)
  assert.equal(sanitize({ retouch: [{ kind: 'polygon', points: [], r: 0 }] }).retouch, undefined)
})

test('μεγαλύτερη ένταση κρύβει και μεγάλες λεπτομέρειες', () => {
  const src = image(400, 400, x => (x % 40 < 20 ? 0 : 255)) // χοντρές ρίγες, σαν μεγάλα γράμματα
  const op: Op = { kind: 'polygon', r: 0, points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }] }
  const contrast = (strength: number) => {
    const out = applyBlur(src, [op], strength)
    const row = Array.from({ length: 80 }, (_, i) => out.data[(200 * 400 + 160 + i) * 4])
    return Math.max(...row) - Math.min(...row)
  }
  assert.ok(contrast(1) > 100)
  assert.ok(contrast(8) < 10)
  assert.equal(sanitize({ blur: 99 }).blur, 10)
  assert.equal(sanitize({ blur: 4 }).blur, undefined)
})

test('η ελεύθερη γραμμή κρατάει το σχήμα της με λίγα σημεία', () => {
  const circle = Array.from({ length: 400 }, (_, i) => ({ x: 0.5 + 0.2 * Math.cos(i / 400 * 2 * Math.PI), y: 0.5 + 0.2 * Math.sin(i / 400 * 2 * Math.PI) }))
  const few = simplify(circle, 1000, 1000, 1)
  assert.ok(few.length > 12 && few.length < 80, String(few.length))
  const area = (points: typeof circle) => {
    const mask = new Uint8Array(1000 * 1000)
    rasterize({ kind: 'polygon', points, r: 0 }, 1000, 1000, { x: 0, y: 0, w: 1000, h: 1000 }, mask)
    return mask.reduce((a, b) => a + b, 0)
  }
  assert.ok(Math.abs(area(few) / area(circle) - 1) < 0.01)
})

test('γραμμή που τέμνει τον εαυτό της δεν αφήνει τρύπα', () => {
  const loop = [[.1, .1], [.9, .1], [.9, .9], [.1, .9], [.1, .1], [.3, .3], [.7, .3], [.7, .7], [.3, .7], [.3, .3]].map(([x, y]) => ({ x, y }))
  const mask = new Uint8Array(100 * 100)
  rasterize({ kind: 'polygon', points: loop, r: 0 }, 100, 100, { x: 0, y: 0, w: 100, h: 100 }, mask)
  assert.equal(mask[50 * 100 + 50], 1)
})
