import { useState } from 'react'
import { zipName, type CodeCount } from '../shared/codes.ts'
import { errorText } from './App.tsx'
import { DateField } from './DateField.tsx'
import { Icon, Modal } from './ui.tsx'

const amount = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

const day = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')

// Πόσοι κωδικοί ακινήτων υπάρχουν στα ονόματα των φακέλων, π.χ. «Ερμού 10 (1234-1235)».
export function Codes({ onClose, onZip }: { onClose(): void; onZip(name: string): void }) {
  const [result, setResult] = useState<CodeCount | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Προτείνεται από την αρχή του μήνα ως σήμερα. Αλλαγή ημερομηνίας ξαναγράφει το όνομα.
  const [dates, setDates] = useState(() => { const now = new Date(); return { from: day(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(now) } })
  const [name, setName] = useState(() => zipName(dates.from, dates.to))
  const change = (patch: Partial<typeof dates>) => { const next = { ...dates, ...patch }; setDates(next); setName(zipName(next.from, next.to)) }
  const backwards = !!dates.from && !!dates.to && dates.from > dates.to
  const zip = async (e: React.FormEvent) => {
    e.preventDefault(); setError('')
    try { const file = await window.api.pickZip(name); if (file) onZip(file) }
    catch (e) { setError(errorText(e)) }
  }

  const choose = async () => {
    setBusy(true); setError('')
    try { setResult(await window.api.countCodes() ?? result) }
    catch (e) { setResult(null); setError(errorText(e)) }
    setBusy(false)
  }

  return (
    <Modal label="Count property codes" onClose={onClose}>
      <form className="dialog" onSubmit={zip}>
        <h2>Count property codes</h2>
        {!result && <p className="hint">Counts the codes in parentheses in the names of all subfolders. For example, “Street 10 (1234-1235)” has 2 codes.</p>}
        {result && <>
          <div className="codes-total" role="status">
            <strong>{amount(result.total, 'code')}</strong>
            <span>{result.total ? `in ${amount(result.folders.length, 'folder')}` : 'No subfolder has a code in parentheses.'}</span>
          </div>
          <p className="path">{result.root}</p>
          {result.folders.length > 0 && (
            <ul className="codes" aria-label="Folders with codes" tabIndex={0}>
              {result.folders.map(f => {
                const at = f.path.lastIndexOf('/')
                return <li key={f.path}><span>{f.path.slice(at + 1)}{at > 0 && <small>{f.path.slice(0, at)}</small>}</span><output>{f.count}</output></li>
              })}
            </ul>
          )}
          {result.unread.length > 0 && <p className="error" role="alert">Could not open: {result.unread.join(', ')}. Codes inside are not counted.</p>}
          {result.folders.length > 0 && <>
            <h3>ZIP with these folders and everything in them</h3>
            <div className="field-row">
              <DateField label="From" value={dates.from} onChange={from => change({ from })} />
              <DateField label="To" value={dates.to} onChange={to => change({ to })} />
            </div>
            <label className="field">ZIP name<input value={name} onChange={e => setName(e.target.value)} /></label>
            {backwards && <p className="error" role="alert">The “From” date is after the “To” date.</p>}
          </>}
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Close</button>
          <button type="button" className={result ? '' : 'primary'} autoFocus disabled={busy} onClick={choose}>
            <Icon name="folder" />{busy ? 'Counting…' : result ? 'Choose another folder' : 'Choose folder'}
          </button>
          {!!result?.folders.length && <button className="primary" disabled={busy || !name.trim()}>Create ZIP</button>}
        </div>
      </form>
    </Modal>
  )
}
