import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULTS, POSITIONS, placeWatermark, sanitizeSettings } from '../src/shared/settings.ts'

test('το logo μένει μέσα στη φωτογραφία σε κάθε θέση, μέγεθος και σχήμα', () => {
  for (const [width, height] of [[4000, 3000], [3000, 4000]])
    for (const logo of [{ width: 800, height: 200 }, { width: 100, height: 900 }])
      for (const size of [5, 25, 100]) for (const position of POSITIONS) {
        const b = placeWatermark(width, height, logo, { size, position, opacity: 50 })
        assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= width && b.y + b.h <= height)
        assert.ok(Math.abs(b.h - b.w * logo.height / logo.width) <= 1 + logo.height / logo.width / 2) // ανοχή στρογγυλοποίησης
      }
})

test('κάτω δεξιά με περιθώριο', () => {
  const b = placeWatermark(1000, 800, { width: 200, height: 100 }, { size: 20, position: 'bottom-right', opacity: 60 })
  assert.deepEqual(b, { x: 776, y: 676, w: 200, h: 100 })
})

test('άκυρες ρυθμίσεις γίνονται προεπιλογές', () => {
  assert.deepEqual(sanitizeSettings(null), DEFAULTS)
  const s = sanitizeSettings({ theme: 'x' as never, watermark: { size: 900, position: 'nowhere' as never, opacity: NaN } })
  assert.equal(s.theme, 'system')
  assert.deepEqual(s.watermark, { size: 100, position: 'bottom-right', opacity: 60 })
})
