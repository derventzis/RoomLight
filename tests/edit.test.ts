import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NEUTRAL, centeredCrop, dragCrop, render, sanitize, toneLut, type Pixels } from '../src/shared/edit.ts'
import { autoStraighten, autoTone } from '../src/shared/analyze.ts'

function image(width: number, height: number, shade: (x: number, y: number) => number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([shade(x, y), shade(x, y), shade(x, y), 255], (y * width + x) * 4)
  return { data, width, height }
}

// Κατακόρυφες λωρίδες γυρισμένες δεξιόστροφα κατά `deg`.
const stripes = (deg: number) => {
  const t = deg * Math.PI / 180
  return image(400, 300, (x, y) => {
    const u = (x - 200) * Math.cos(t) + (y - 150) * Math.sin(t)
    return 40 + 180 * Math.min(1, Math.max(0, 0.5 + 4 * Math.sin(u / 14)))
  })
}

test('χωρίς αλλαγές, η εικόνα μένει ίδια', () => {
  const src = image(20, 10, (x, y) => x * 10 + y)
  assert.deepEqual(render(src, NEUTRAL).data, src.data)
})

test('οι καμπύλες δεν αναστρέφουν ποτέ τους τόνους', () => {
  for (const b of [-100, 0, 100]) for (const c of [-100, 0, 100])
    for (const h of [-100, 0, 100]) for (const s of [-100, 0, 100]) {
      const lut = toneLut({ ...NEUTRAL, brightness: b, contrast: c, highlights: h, shadows: s })
      for (let i = 1; i < 256; i++) assert.ok(lut[i] >= lut[i - 1], `${[b, c, h, s]} στο ${i}`)
    }
})

test('crop δίνει το σωστό κομμάτι', () => {
  const out = render(image(100, 80, x => x), { ...NEUTRAL, crop: { x: 0.5, y: 0.25, w: 0.5, h: 0.5 } })
  assert.equal(out.width, 50)
  assert.equal(out.height, 40)
  assert.equal(out.data[0], 50)
})

test('ίσιωμα και φακός δεν αφήνουν κενά στις άκρες', () => {
  const white = image(120, 80, () => 255)
  for (const lens of [-100, 100]) for (const straighten of [-15, 15]) {
    const out = render(white, { ...NEUTRAL, lens, straighten })
    assert.ok(out.data.every(v => v === 255))
  }
})

test('auto straighten βρίσκει την κλίση και τη διορθώνει', () => {
  for (const tilt of [-6, -2, 0, 3.5]) {
    const src = stripes(tilt)
    const fix = autoStraighten(src)
    assert.ok(Math.abs(fix + tilt) <= 0.5, `κλίση ${tilt}, διόρθωση ${fix}`)
    assert.ok(Math.abs(autoStraighten(render(src, { ...NEUTRAL, straighten: fix }))) <= 0.5)
  }
})

test('auto straighten δεν αγγίζει εικόνα χωρίς ακμές', () =>
  assert.equal(autoStraighten(image(200, 150, () => 128)), 0))

test('auto tone φωτίζει τη σκοτεινή και κρατάει τη φωτεινή', () => {
  const dark = autoTone(image(100, 100, x => 10 + x / 2))
  assert.ok(dark.brightness > 20 && dark.shadows >= 0)
  const bright = autoTone(image(100, 100, x => 150 + x))
  assert.ok(bright.brightness <= 0 && bright.highlights < 0)
})

test('crop με αναλογία μένει μέσα στο κάδρο και κρατάει την αναλογία', () => {
  const start = centeredCrop(16 / 9, 1600, 1200)
  assert.ok(Math.abs(start.w * 1600 / (start.h * 1200) - 16 / 9) < 1e-9)
  const n = start.w / start.h
  for (const handle of ['nw', 'ne', 'sw', 'se'] as const)
    for (const d of [-2, -0.1, 0.1, 2]) {
      const c = dragCrop(start, handle, d, d, n)
      assert.ok(c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9)
      assert.ok(Math.abs(c.w / c.h - n) < 1e-9)
    }
})

test('άκυρες τιμές καθαρίζονται', () => {
  const e = sanitize({ brightness: 999, straighten: NaN, crop: { x: 2, y: -1, w: 0.5, h: 0.5 } })
  assert.equal(e.brightness, 100)
  assert.equal(e.straighten, 0)
  assert.deepEqual(e.crop, { x: 0.5, y: 0, w: 0.5, h: 0.5 })
})

// Δωμάτιο με κάμερα που γέρνει κατά `roll` μοίρες και κοιτάει λίγο κάτω: οι τοίχοι συγκλίνουν.
function room(roll: number, pitch: number, walls: number[]) {
  const W = 900, H = 675, half = Math.hypot(W, H) / 2, r = Math.tan(roll * Math.PI / 180)
  const data = new Uint8ClampedArray(W * H * 4).fill(255)
  for (let y = 0; y < H; y++) {
    const v = (y - H / 2) / half
    for (let x = 0; x < W; x++) {
      let shade = 0
      for (let part = 0; part < 8; part++) { // μαλακές ακμές, όπως σε φωτογραφία
        const u = (x + part / 8 - W / 2) / half
        const base = (u - r * v) / (1 - pitch * v) // σταθερό πάνω σε κάθε κατακόρυφη ευθεία του χώρου
        shade += (120 + 90 * (walls.filter(w => base > w).length % 2)) / 8
      }
      data.fill(shade, (y * W + x) * 4, (y * W + x) * 4 + 3)
    }
  }
  return { data, width: W, height: H }
}

test('auto straighten ξεχωρίζει την κλίση από την προοπτική', () => {
  for (const pitch of [0, 0.2, -0.2]) {
    for (const roll of [0, 2.5, -4]) {
      const fix = autoStraighten(room(roll, pitch, [-0.6, -0.45, 0.3, 0.65]))
      assert.ok(Math.abs(fix - roll) <= 0.4, `roll ${roll}, pitch ${pitch}: ${fix}`)
    }
  }
})
