export const POSITIONS = [
  'top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'
] as const
export type Position = typeof POSITIONS[number]

export interface Watermark {
  size: number // πλάτος του logo ως % του πλάτους της φωτογραφίας
  position: Position
  opacity: number // 0..100
}

export interface Settings {
  theme: 'system' | 'light' | 'dark'
  workDir: string | null // WIP: τα διαμερίσματα υπό επεξεργασία (φάκελος που κάνει sync)
  exportDir: string | null // DONE: οι τελικοί φάκελοι
  logo: { width: number; height: number; rev: number } | null
  watermark: Watermark
}

export const DEFAULTS: Settings = {
  theme: 'system', workDir: null, exportDir: null, logo: null,
  watermark: { size: 25, position: 'bottom-right', opacity: 60 }
}

export function sanitizeSettings(input: Partial<Settings> | null | undefined): Settings {
  const s = input ?? {}
  const w: Partial<Watermark> = s.watermark ?? {}
  const num = (v: unknown, lo: number, hi: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback
  return {
    theme: s.theme === 'light' || s.theme === 'dark' ? s.theme : 'system',
    workDir: typeof s.workDir === 'string' && s.workDir ? s.workDir : null,
    exportDir: typeof s.exportDir === 'string' && s.exportDir ? s.exportDir : null,
    logo: s.logo && s.logo.width > 0 && s.logo.height > 0 ? s.logo : null,
    watermark: {
      size: num(w.size, 5, 100, DEFAULTS.watermark.size),
      position: POSITIONS.includes(w.position as Position) ? w.position as Position : DEFAULTS.watermark.position,
      opacity: num(w.opacity, 0, 100, DEFAULTS.watermark.opacity)
    }
  }
}

// Θέση και μέγεθος του logo σε pixel. Κοινό για την προεπισκόπηση και το export.
export function placeWatermark(
  width: number, height: number, logo: { width: number; height: number }, watermark: Watermark
) {
  const margin = Math.round(Math.min(width, height) * 0.03)
  let w = width * watermark.size / 100
  let h = w * logo.height / logo.width
  // Πολύ μεγάλο ή ψηλό logo μικραίνει ώστε να χωράει ολόκληρο.
  const fit = Math.min(1, (width - 2 * margin) / w, (height - 2 * margin) / h)
  w = Math.round(w * fit)
  h = Math.round(h * fit)
  const { position } = watermark
  const x = position.endsWith('left') ? margin : position.endsWith('right') ? width - margin - w : Math.round((width - w) / 2)
  const y = position.startsWith('top') ? margin : position.startsWith('bottom') ? height - margin - h : Math.round((height - h) / 2)
  return { x, y, w, h }
}
