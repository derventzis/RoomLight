// Αυτόματες ρυθμίσεις, τοπικά και χωρίς μοντέλα: στατιστικά φωτεινότητας και κατεύθυνση ακμών.
import { toneLut, NEUTRAL, type Edit, type Pixels } from './edit.ts'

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

// --- Ίσιωμα ---

interface Line { x: number; y: number; slope: number; length: number } // μέσο και dx/dy, από το κέντρο, σε μισές διαγώνιους

const MAX_TILT = 20 // μοίρες από την κατακόρυφο που ψάχνουμε γραμμές (κλίση κάμερας + προοπτική)
// Συνηθισμένη απόκλιση όταν κρατάς το κινητό στο χέρι. Μεγαλύτερες γωνίες γίνονται δεκτές μόνο με πολλές γραμμές
// που συμφωνούν, και όταν υπάρχουν γραμμές μόνο σε μία πλευρά η κλίση τους αποδίδεται κυρίως στην προοπτική.
const ROLL = 0.045, PITCH = 0.15, DOUBT = 0.04
const MAX_AUTO = 10 // πιο μεγάλη κλίση είναι σχεδόν πάντα σκόπιμη λήψη ή σχέδιο
const rad = (deg: number) => deg * Math.PI / 180

// Οι σχεδόν κατακόρυφες ευθείες της φωτογραφίας: γειτονικά pixel με ίδια κατεύθυνση ακμής ενώνονται
// και μένουν όσα σχηματίζουν λεπτή, μακριά γραμμή. Έτσι υφές, κουρτίνες και φυτά δεν μετράνε.
function uprightLines(src: Pixels): Line[] {
  const { width: W, height: H } = src
  const gray = luminance(src)
  const s = new Float32Array(W * H)
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x
      s[i] = (4 * gray[i] + 2 * (gray[i - 1] + gray[i + 1] + gray[i - W] + gray[i + W])
        + gray[i - W - 1] + gray[i - W + 1] + gray[i + W - 1] + gray[i + W + 1]) / 16
    }
  }
  const angle = new Float32Array(W * H).fill(NaN)
  const strength = new Float32Array(W * H)
  const seeds: number[] = []
  const limit = Math.tan(rad(MAX_TILT + 5))
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x
      // Scharr: δίνει ακριβέστερη γωνία από το Sobel.
      const gx = 3 * (s[i - W + 1] - s[i - W - 1] + s[i + W + 1] - s[i + W - 1]) + 10 * (s[i + 1] - s[i - 1])
      const gy = 3 * (s[i + W - 1] - s[i - W - 1] + s[i + W + 1] - s[i - W + 1]) + 10 * (s[i + W] - s[i - W])
      const g = Math.hypot(gx, gy)
      if (g < 80 || Math.abs(gy) > limit * Math.abs(gx)) continue
      angle[i] = Math.atan(gy / gx)
      strength[i] = gx > 0 ? g : -g // το πρόσημο ξεχωρίζει τις δύο άκρες μιας λεπτής γραμμής
      seeds.push(i)
    }
  }
  seeds.sort((a, b) => Math.abs(strength[b]) - Math.abs(strength[a]))

  const lines: Line[] = []
  const used = new Uint8Array(W * H)
  const half = Math.hypot(W, H) / 2, near = rad(12)
  const area: number[] = []
  for (const seed of seeds) {
    if (used[seed]) continue
    area.length = 0
    area.push(seed)
    used[seed] = 1
    let sum = angle[seed]
    for (let n = 0; n < area.length; n++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = area[n] + dy * W + dx
          if (used[j] || Number.isNaN(angle[j]) || strength[j] * strength[seed] < 0) continue
          if (Math.abs(angle[j] - sum / area.length) > near) continue
          used[j] = 1
          sum += angle[j]
          area.push(j)
        }
      }
    }
    if (area.length < H * 0.04) continue
    let w = 0, mx = 0, my = 0, top = H, bottom = 0
    for (const i of area) {
      const g = Math.abs(strength[i]), x = i % W, y = i / W | 0
      w += g; mx += g * x; my += g * y
      top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
    mx /= w; my /= w
    let xy = 0, yy = 0, xx = 0
    for (const i of area) {
      const g = Math.abs(strength[i]), x = i % W - mx, y = (i / W | 0) - my
      xy += g * x * y; yy += g * y * y; xx += g * x * x
    }
    const slope = xy / yy, length = bottom - top
    const spread = Math.sqrt(Math.max(0, xx - slope * xy) / w) // πάχος γύρω από την ευθεία, σε pixel
    if (length < H * 0.05 || spread > 1.8 || Math.abs(slope) > Math.tan(rad(MAX_TILT))) continue
    lines.push({ x: (mx - W / 2) / half, y: (my - H / 2) / half, slope, length: length / H })
  }
  return lines.sort((a, b) => b.length - a.length).slice(0, 90)
}

// Γωνία ισιώματος. Όταν η κάμερα κοιτάει λίγο πάνω ή κάτω, οι κατακόρυφοι τοίχοι γέρνουν αντίθετα
// δεξιά και αριστερά. Γι' αυτό βρίσκουμε μαζί κλίση (roll) και προοπτική (pitch): slope = roll + pitch * (slope*y - x).
// Κρατάμε την κλίση στο κέντρο, που είναι και η μόνη που διορθώνεται με στροφή.
export function autoStraighten(src: Pixels): number {
  const lines = uprightLines(src)
  const lever = (l: Line) => l.slope * l.y - l.x
  const close = rad(0.8)
  const support = (roll: number, pitch: number) => {
    let sum = 0
    for (const l of lines) {
      const d = (l.slope - roll - pitch * lever(l)) / close
      if (d > -1 && d < 1) sum += l.length * (1 - d * d)
    }
    return sum - DOUBT * ((roll / ROLL) ** 2 + (pitch / PITCH) ** 2)
  }
  let best = { score: 0, roll: 0, pitch: 0 }
  const attempt = (roll: number, pitch: number) => {
    if (Math.abs(roll) > rad(MAX_AUTO) || Math.abs(pitch) > 0.6) return
    const score = support(roll, pitch)
    if (score > best.score) best = { score, roll, pitch }
  }
  lines.forEach((a, i) => {
    attempt(a.slope, 0)
    for (const b of lines.slice(i + 1)) {
      const span = lever(a) - lever(b)
      if (Math.abs(span) < 0.15) continue
      const pitch = (a.slope - b.slope) / span
      attempt(a.slope - pitch * lever(a), pitch)
    }
  })
  // Χωρίς αρκετές γραμμές που συμφωνούν δεν αγγίζουμε τη φωτογραφία.
  if (best.score < 0.3) return 0

  // Ελάχιστα τετράγωνα σε όσες συμφωνούν, με τις ίδιες προσδοκίες για κλίση και προοπτική.
  const noise = rad(0.5) ** 2
  let { roll, pitch } = best
  for (let pass = 0; pass < 5; pass++) {
    let w = noise / ROLL ** 2, u = 0, m = 0, uu = noise / PITCH ** 2, um = 0
    for (const l of lines) {
      const k = lever(l), d = (l.slope - roll - pitch * k) / close
      if (Math.abs(d) >= 1) continue
      const g = l.length * (1 - d * d) ** 2
      w += g; u += g * k; m += g * l.slope; uu += g * k * k; um += g * k * l.slope
    }
    const det = w * uu - u * u
    if (!(det > 1e-9)) break
    roll = (uu * m - u * um) / det
    pitch = (w * um - u * m) / det
  }
  const fix = Math.round(Math.atan(roll) * 1800 / Math.PI) / 10
  return Math.abs(fix) < 0.2 || Math.abs(fix) > MAX_AUTO ? 0 : fix
}
