import { useEffect, useRef, useState } from 'react'
import { readDate, showDate } from '../shared/dates.ts'
import { Icon } from './ui.tsx'

// Το πεδίο ημερομηνίας του browser ακολουθεί τη γλώσσα του υπολογιστή. Εδώ γράφεται πάντα μέρα/μήνας/έτος,
// και από εκείνο κρατάμε μόνο το ημερολόγιο.
export function DateField({ label, value, onChange }: { label: string; value: string; onChange(iso: string): void }) {
  const [text, setText] = useState(() => showDate(value))
  const field = useRef<HTMLInputElement>(null), calendar = useRef<HTMLInputElement>(null)
  const wrong = readDate(text) === null
  useEffect(() => { setText(current => readDate(current) === value ? current : showDate(value)) }, [value])
  useEffect(() => { field.current!.setCustomValidity(wrong ? 'Write the date as day/month/year, for example 27/12/2026.' : '') }, [wrong])

  return (
    <div className="field date">
      <label>{label}
        <input ref={field} value={text} placeholder="DD/MM/YYYY" autoComplete="off" aria-invalid={wrong}
          onChange={e => { setText(e.target.value); const iso = readDate(e.target.value); if (iso !== null) onChange(iso) }}
          onBlur={() => { if (!wrong) setText(showDate(value)) }} />
      </label>
      <button type="button" className="icon" aria-label={`Calendar: ${label}`} onClick={() => calendar.current!.showPicker()}><Icon name="calendar" /></button>
      <input ref={calendar} type="date" className="calendar" tabIndex={-1} aria-hidden="true" value={value}
        onChange={e => { setText(showDate(e.target.value)); onChange(e.target.value) }} />
    </div>
  )
}
