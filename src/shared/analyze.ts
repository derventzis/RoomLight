// Αυτόματες ρυθμίσεις, τοπικά και χωρίς μοντέλα: στατιστικά φωτεινότητας και κατεύθυνση ακμών.
import { MAX_STRAIGHTEN, toneLut, NEUTRAL, type Edit, type Pixels } from './edit.ts'

function luminance({ data, width, height }: Pixels): Uint8Array {
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++)
    gray[i] = (data[i * 4] * 54 + data[i * 4 + 1] * 183 + data[i * 4 + 2] * 19) >> 8
  return gray
}

export type Tone = Pick<Edit, 'brightness' | 'contrast' | 'highlights' | 'shadows'>

export function autoTone(src: Pixels): Tone {
  const gray = luminance(src)
  const hist = new Array<number>(256).fill(0)
  for (const v of gray) hist[v]++
  const percentile = (p: number) => {
    let sum = 0
    for (let v = 0; v < 256; v++) if ((sum += hist[v]) >= p * gray.length) return v
    return 255
  }
  const p5 = percentile(0.05), median = percentile(0.5), p95 = percentile(0.95)
  const round = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)))

  // Η διάμεσος πάει ένα μέρος του δρόμου προς ένα φωτεινό, «μεσιτικό» 0.52.
  const m = Math.min(0.95, Math.max(0.03, median / 255))
  const brightness = round(-Math.log2(Math.log(0.52) / Math.log(m)) * 100 * 0.7, -30, 55)
  const lut = toneLut({ ...NEUTRAL, brightness })
  const low = lut[p5] / 255, high = lut[p95] / 255
  return {
    brightness,
    shadows: round((0.18 - low) * 350, 0, 60),
    highlights: round((0.86 - high) * 350, -60, 0),
    contrast: round((0.7 - (high - low)) * 60, 0, 25)
  }
}

// Γωνία ισιώματος από τις σχεδόν κατακόρυφες ακμές (τοίχοι, κουφώματα). Οι οριζόντιες
// αγνοούνται, γιατί λόγω προοπτικής συγκλίνουν και θα έδιναν λάθος αποτέλεσμα.
export function autoStraighten(src: Pixels): number {
  const { width: W, height: H } = src
  const gray = luminance(src)
  const smooth = new Float32Array(W * H)
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x
      smooth[i] = (4 * gray[i] + 2 * (gray[i - 1] + gray[i + 1] + gray[i - W] + gray[i + W])
        + gray[i - W - 1] + gray[i - W + 1] + gray[i + W - 1] + gray[i + W + 1]) / 16
    }
  }

  const RANGE = 10, STEP = 0.25, BINS = 2 * RANGE / STEP + 1
  const hist = new Float64Array(BINS)
  const s = smooth
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x
      // Scharr: δίνει ακριβέστερη γωνία από το Sobel.
      const gx = 3 * (s[i - W + 1] - s[i - W - 1] + s[i + W + 1] - s[i + W - 1]) + 10 * (s[i + 1] - s[i - 1])
      const gy = 3 * (s[i + W - 1] - s[i - W - 1] + s[i + W + 1] - s[i - W + 1]) + 10 * (s[i + W] - s[i - W])
      const strength = Math.hypot(gx, gy)
      if (strength < 300 || !gx) continue
      const angle = Math.atan(gy / gx) * 180 / Math.PI
      if (Math.abs(angle) > RANGE) continue
      hist[Math.round((angle + RANGE) / STEP)] += strength
    }
  }

  const around = (i: number, radius: number) => {
    let sum = 0, moment = 0
    for (let j = Math.max(0, i - radius); j <= Math.min(BINS - 1, i + radius); j++) {
      sum += hist[j]; moment += hist[j] * j
    }
    return { sum, center: sum ? moment / sum : i }
  }
  let best = 0, total = 0
  for (let i = 0; i < BINS; i++) {
    total += hist[i]
    if (around(i, 2).sum > around(best, 2).sum) best = i
  }
  const peak = around(best, 3)
  // Χωρίς καθαρή κορυφή (ή με ελάχιστες ακμές) δεν αγγίζουμε τη φωτογραφία.
  if (total < H * 2000 || peak.sum < total * 0.2) return 0
  const tilt = peak.center * STEP - RANGE
  const fix = Math.round(-tilt * 10) / 10
  return Math.abs(fix) < 0.2 ? 0 : Math.min(MAX_STRAIGHTEN, Math.max(-MAX_STRAIGHTEN, fix))
}
