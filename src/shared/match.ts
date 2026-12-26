// Έξυπνη πρόταση περιοχής: αγνοεί τόνους/κεφαλαία και καταλαβαίνει greeklish.
const LATIN: Record<string, string> = {
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm',
  ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'i', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o'
}

export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ς/g, 'σ').trim().replace(/\s+/g, ' ')
}

function latin(text: string): string {
  return [...normalize(text)].map(c => LATIN[c] ?? c).join('')
    .replace(/ei|oi|y/g, 'i').replace(/ai/g, 'e').replace(/ou/g, 'u')
}

export function suggestRegions(query: string, regions: string[]): string[] {
  const q = normalize(query)
  const sorted = [...regions].sort((a, b) => a.localeCompare(b, 'el'))
  if (!q) return sorted
  const ql = latin(query)
  const rank = (r: string) => {
    const n = normalize(r), l = latin(r)
    if (n.startsWith(q) || l.startsWith(ql)) return 0
    if (n.includes(q) || l.includes(ql)) return 1
    return 2
  }
  return sorted.filter(r => rank(r) < 2).sort((a, b) => rank(a) - rank(b))
}

// Αν η περιοχή υπάρχει ήδη, κρατάμε την αρχική γραφή της (όχι διπλούς φακέλους).
export function canonicalRegion(typed: string, regions: string[]): string {
  return regions.find(r => normalize(r) === normalize(typed)) ?? typed.trim().replace(/\s+/g, ' ')
}
