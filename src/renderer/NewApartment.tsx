import { useRef, useState } from 'react'
import { suggestRegions } from '../shared/match.ts'
import { errorText } from './App.tsx'
import { Icon, Modal, count, useFileDrop } from './ui.tsx'

interface Props {
  regions: string[]
  initial: string[] // φωτογραφίες που σύρθηκαν στην αρχική οθόνη
  onClose(): void
  onCreated(): Promise<void>
}

export function NewApartment({ regions, initial, onClose, onCreated }: Props) {
  const [region, setRegion] = useState('')
  const [address, setAddress] = useState('')
  const [paths, setPaths] = useState(initial)
  const [listOpen, setListOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [added, setAdded] = useState<string[]>([]) // όσα μπήκαν όσο είναι ανοιχτό το παράθυρο
  const street = useRef<HTMLInputElement>(null)

  const add = (more: string[]) => { setPaths(all => [...new Set([...all, ...more])]); setError('') }
  const drop = useFileDrop(add, e => setError(errorText(e)))

  const matches = suggestRegions(region, regions).filter(r => r !== region)
  const showList = listOpen && matches.length > 0
  const choose = (r: string) => { setRegion(r); setListOpen(false) }

  const onRegionKey = (e: React.KeyboardEvent) => {
    if (!showList) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % matches.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i - 1 + matches.length) % matches.length) }
    else if (e.key === 'Enter') { e.preventDefault(); choose(matches[active] ?? matches[0]) }
    else if (e.key === 'Tab' && region) choose(matches[active] ?? matches[0])
    else if (e.key === 'Escape') { e.preventDefault(); setListOpen(false) }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const { apartment, failed } = await window.api.create(region, address, paths)
      // Το παράθυρο μένει ανοιχτό για το επόμενο: συνήθως μπαίνουν πολλά μαζί, και συχνά στην ίδια περιοχή.
      setAdded(all => [`${apartment.address}, ${apartment.region}`, ...all])
      setRegion(apartment.region); setAddress(''); setPaths([])
      if (failed.length) setError(`Could not read: ${failed.join(', ')}`)
      street.current?.focus()
      // Η λίστα από πίσω ανανεώνεται χωρίς αναμονή, ώστε να μη χαθεί το Enter του επόμενου.
      onCreated().catch(err => setError(errorText(err)))
    } catch (err) { setError(errorText(err)) }
    setBusy(false)
  }

  return (
    <Modal label="New apartment" onClose={() => { if (!busy) onClose() }}>
      <form className="dialog" onSubmit={submit} {...drop.handlers}>
        <h2>New apartment</h2>
        <label className="field">Area
          <input autoFocus readOnly={busy} value={region} autoComplete="off"
            onChange={e => { setRegion(e.target.value); setListOpen(true); setActive(0) }}
            onFocus={() => setListOpen(true)} onBlur={() => setListOpen(false)} onKeyDown={onRegionKey} />
          {showList && (
            <ul className="suggestions">
              {matches.map((r, i) => (
                <li key={r} className={i === active ? 'active' : ''}
                  onMouseDown={e => { e.preventDefault(); choose(r) }}>{r}</li>
              ))}
            </ul>
          )}
        </label>
        <label className="field">Street and number
          <input ref={street} readOnly={busy} value={address} onChange={e => setAddress(e.target.value)} />
        </label>
        <button type="button" disabled={busy} className={`dropzone${drop.over ? ' over' : ''}`}
          onClick={async () => { const p = await window.api.pickPhotos(); if (p.length) add(p) }}>
          <Icon name={paths.length ? 'check' : 'addPhoto'} />
          <strong>{paths.length ? count(paths.length) : 'Upload photos (optional)'}</strong>
          <small>{paths.length ? 'Click or drag to add more' : 'Or leave empty and put them in the apartment’s folder later'}</small>
        </button>
        {paths.length > 0 && !busy && <button type="button" className="quiet" onClick={() => setPaths([])}>Remove all</button>}
        {error && <p className="error" role="alert">{error}</p>}
        {added.length > 0 && (
          <div className="added" role="status">
            <strong>Added {added.length}</strong>
            <ul>{added.map((name, i) => <li key={added.length - i}><Icon name="check" />{name}</li>)}</ul>
          </div>
        )}
        <div className="actions">
          <button type="button" onClick={onClose} disabled={busy}>{added.length ? 'Done' : 'Cancel'}</button>
          <button className="primary" disabled={busy || !region.trim() || !address.trim()}>
            {busy ? 'Adding…' : 'Add apartment'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
