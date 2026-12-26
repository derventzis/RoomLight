// Αφαίρεση μικρών αντικειμένων χωρίς μοντέλο: η τρύπα γεμίζει με κομμάτια από τον γύρω χώρο
// (PatchMatch σε πολλές κλίμακες). Με σταθερό «τυχαίο», ώστε το αποτέλεσμα να βγαίνει πάντα ίδιο.

interface Level { w: number; h: number; rgb: Float32Array; mask: Uint8Array }

const R = 3 // κομμάτια 7x7

function half({ w, h, rgb, mask }: Level): Level {
  const nw = (w + 1) >> 1, nh = (h + 1) >> 1
  const out: Level = { w: nw, h: nh, rgb: new Float32Array(nw * nh * 3), mask: new Uint8Array(nw * nh) }
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const o = y * nw + x
      const sum = [0, 0, 0]
      let n = 0
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = Math.min(h - 1, 2 * y + dy) * w + Math.min(w - 1, 2 * x + dx)
          if (mask[i]) { out.mask[o] = 1; continue }
          for (let c = 0; c < 3; c++) sum[c] += rgb[i * 3 + c]
          n++
        }
      }
      for (let c = 0; c < 3; c++) out.rgb[o * 3 + c] = n ? sum[c] / n : 0
    }
  }
  return out
}

// Πρώτη εκτίμηση: γέμισμα από την περίμετρο προς το κέντρο.
function peel({ w, h, rgb, mask }: Level) {
  const unknown = Uint8Array.from(mask)
  let left: number[] = []
  unknown.forEach((m, i) => m && left.push(i))
  while (left.length) {
    const filled: number[] = [], rest: number[] = []
    for (const i of left) {
      const x = i % w, y = i / w | 0
      const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
        .filter(j => j >= 0 && !unknown[j])
      if (!near.length) { rest.push(i); continue }
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = near.reduce((s, j) => s + rgb[j * 3 + c], 0) / near.length
      filled.push(i)
    }
    if (!filled.length) return
    for (const i of filled) unknown[i] = 0
    left = rest
  }
}

function solve(level: Level, coarse: { w: number; nnf: Int32Array } | null, rounds: number, rand: () => number) {
  const { w, h, rgb, mask } = level
  // Πηγές: κέντρα κομματιών που δεν ακουμπούν καθόλου την τρύπα.
  const blocked = new Uint8Array(w * h)
  const targets: number[] = []
  const reach = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue
      for (let v = Math.max(0, y - R); v <= Math.min(h - 1, y + R); v++)
        for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u++) blocked[v * w + u] = reach[v * w + u] = 1
    }
  }
  const sources: number[] = []
  for (let y = R; y < h - R; y++)
    for (let x = R; x < w - R; x++) if (!blocked[y * w + x]) sources.push(y * w + x)
  for (let i = 0; i < w * h; i++) if (reach[i]) targets.push(i)
  if (!sources.length) return null
  const valid = new Uint8Array(w * h)
  for (const s of sources) valid[s] = 1

  const nnf = new Int32Array(w * h).fill(-1)
  const dist = new Float64Array(w * h)

  // Μέση τετραγωνική διαφορά δύο κομματιών· σταματά νωρίς αν ξεπεράσει το `limit`.
  const distance = (t: number, s: number, limit: number) => {
    const tx = t % w, ty = t / w | 0
    let sum = 0, n = 0
    const max = limit * (2 * R + 1) ** 2
    for (let dy = -R; dy <= R; dy++) {
      if (ty + dy < 0 || ty + dy >= h) continue
      for (let dx = -R; dx <= R; dx++) {
        if (tx + dx < 0 || tx + dx >= w) continue
        const a = (t + dy * w + dx) * 3, b = (s + dy * w + dx) * 3
        const r = rgb[a] - rgb[b], g = rgb[a + 1] - rgb[b + 1], bl = rgb[a + 2] - rgb[b + 2]
        sum += r * r + g * g + bl * bl
        n++
      }
      if (sum > max) return Infinity
    }
    return sum / n
  }

  const attempt = (t: number, x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return
    const s = y * w + x
    if (!valid[s] || s === nnf[t]) return
    const d = distance(t, s, dist[t])
    if (d < dist[t]) { dist[t] = d; nnf[t] = s }
  }

  for (const t of targets) {
    let s = -1
    if (coarse) {
      const x = t % w, y = t / w | 0
      const from = coarse.nnf[(y >> 1) * coarse.w + (x >> 1)]
      if (from >= 0) {
        const sx = (from % coarse.w) * 2 + (x & 1), sy = (from / coarse.w | 0) * 2 + (y & 1)
        if (sx < w && sy < h && valid[sy * w + sx]) s = sy * w + sx
      }
    }
    nnf[t] = s >= 0 ? s : sources[rand() * sources.length | 0]
  }

  for (let round = 0; round < rounds; round++) {
    for (const t of targets) dist[t] = distance(t, nnf[t], Infinity)
    for (let pass = 0; pass < 2; pass++) {
      const dir = pass ? -1 : 1
      for (let k = 0; k < targets.length; k++) {
        const t = targets[pass ? targets.length - 1 - k : k]
        const x = t % w, y = t / w | 0
        // Διάδοση από γείτονες και μετά τυχαία αναζήτηση όλο και πιο κοντά.
        if (x - dir >= 0 && x - dir < w && nnf[t - dir] >= 0)
          attempt(t, nnf[t - dir] % w + dir, nnf[t - dir] / w | 0)
        if (y - dir >= 0 && y - dir < h && nnf[t - dir * w] >= 0)
          attempt(t, nnf[t - dir * w] % w, (nnf[t - dir * w] / w | 0) + dir)
        for (let span = Math.max(w, h); span >= 1; span >>= 1) {
          attempt(t, nnf[t] % w + Math.round((rand() * 2 - 1) * span),
            (nnf[t] / w | 0) + Math.round((rand() * 2 - 1) * span))
        }
      }
    }

    // Κάθε pixel της τρύπας παίρνει τον σταθμισμένο μέσο όρο όσων προτείνουν τα γύρω κομμάτια.
    const typical = targets.map(t => dist[t]).sort((a, b) => a - b)[targets.length >> 1] + 1
    const acc = new Float64Array(w * h * 4)
    for (const t of targets) {
      const tx = t % w, ty = t / w | 0, s = nnf[t]
      const weight = Math.exp(-dist[t] / typical * 2) + 1e-9
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          if (tx + dx < 0 || tx + dx >= w || ty + dy < 0 || ty + dy >= h) continue
          const i = t + dy * w + dx
          if (!mask[i]) continue
          const j = (s + dy * w + dx) * 3
          for (let c = 0; c < 3; c++) acc[i * 4 + c] += rgb[j + c] * weight
          acc[i * 4 + 3] += weight
        }
      }
    }
    for (const i of targets) {
      if (mask[i] && acc[i * 4 + 3])
        for (let c = 0; c < 3; c++) rgb[i * 3 + c] = acc[i * 4 + c] / acc[i * 4 + 3]
    }
  }
  return { w, nnf }
}

// Γεμίζει επί τόπου τα pixel του `data` (RGBA, w x h) όπου mask = 1. false αν δεν υπάρχει γύρω χώρος.
export function inpaint(data: Uint8Array | Uint8ClampedArray, w: number, h: number, mask: Uint8Array): boolean {
  const base: Level = { w, h, rgb: new Float32Array(w * h * 3), mask }
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) base.rgb[i * 3 + c] = data[i * 4 + c]

  const levels = [base]
  while (levels.length < 7) {
    const last = levels[levels.length - 1]
    if (Math.min(last.w, last.h) < 8 * R) break
    const next = half(last)
    // Δεν μικραίνουμε τόσο που να μη μένει καθαρός γύρω χώρος.
    let masked = 0
    for (const m of next.mask) masked += m
    if (masked > next.mask.length * 0.4) break
    levels.push(next)
  }

  let seed = 12345
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  let found: { w: number; nnf: Int32Array } | null = null
  for (let l = levels.length - 1; l >= 0; l--) {
    const level = levels[l]
    if (l === levels.length - 1) peel(level)
    else {
      const up = levels[l + 1]
      for (let i = 0; i < level.w * level.h; i++) {
        if (!level.mask[i]) continue
        const j = ((i / level.w | 0) >> 1) * up.w + ((i % level.w) >> 1)
        for (let c = 0; c < 3; c++) level.rgb[i * 3 + c] = up.rgb[j * 3 + c]
      }
    }
    found = solve(level, found, l === 0 ? 2 : 5, rand)
    if (!found && l === 0) return false
  }

  for (let i = 0; i < w * h; i++) {
    if (mask[i]) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(base.rgb[i * 3 + c])
  }
  return true
}
