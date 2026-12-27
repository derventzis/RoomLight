// Στην οθόνη 27/12/2026, μέσα στην εφαρμογή 2026-12-27.
export const showDate = (iso: string) => iso.split('-').reverse().join('/')

// null: δεν είναι ημερομηνία. Δέχεται και 5/1/2026, 05.01.2026, 05-01-2026.
export function readDate(text: string): string | null {
  if (!text.trim()) return ''
  const m = /^\s*(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\s*$/.exec(text)
  if (!m) return null
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  const date = new Date(`${iso}T00:00:00Z`)
  return !isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null
}
