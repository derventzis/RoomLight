import { useState } from 'react'
import { MAX_CROP_PERCENT, MAX_TOTAL, MIN_CROP_PERCENT } from '../shared/copies.ts'
import { errorText } from './App.tsx'
import { Icon, Modal, count, useFileDrop } from './ui.tsx'

interface Props {
  onClose(): void
  onMake(paths: string[], total: number, percent: number): void
}

const saved = (key: string, fallback: string) => localStorage.getItem(key) ?? fallback

// Συμπληρώνει έναν φάκελο με κομμένα αντίγραφα ώσπου να έχει όσες φωτογραφίες ζητήθηκαν.
export function Copies({ onClose, onMake }: Props) {
  const [paths, setPaths] = useState<string[]>([])
  const [total, setTotal] = useState(() => saved('copiesTotal', '25'))
  const [percent, setPercent] = useState(() => saved('copiesCrop', '1'))
  const [error, setError] = useState('')
  const take = (next: string[]) => { setPaths([...new Set(next)]); setError('') }
  const drop = useFileDrop(take, e => setError(errorText(e)))

  const wanted = Number(total), crop = Number(percent), needed = wanted - paths.length
  const problem = !Number.isInteger(wanted) || wanted < 1 || wanted > MAX_TOTAL ? `The total can be up to ${MAX_TOTAL}.`
    : !(crop >= MIN_CROP_PERCENT && crop <= MAX_CROP_PERCENT) ? `The crop can be from ${MIN_CROP_PERCENT}% to ${MAX_CROP_PERCENT}%.`
    : paths.length && needed <= 0 ? `You chose ${count(paths.length)} already. Set a larger total.` : ''
  const rounds = Math.ceil(needed / paths.length)
  const most = Math.round((1 - (1 - crop / 100) ** rounds) * 1000) / 10

  return (
    <Modal label="Cropped copies" onClose={onClose}>
      <form className="dialog" {...drop.handlers} onSubmit={e => {
        e.preventDefault()
        localStorage.setItem('copiesTotal', total); localStorage.setItem('copiesCrop', percent)
        onMake(paths, wanted, crop)
      }}>
        <h2>Cropped copies</h2>
        <p className="hint">Fills up a folder with slightly cropped copies of its photos, until it has as many as you need.</p>
        <button type="button" autoFocus className={`dropzone${drop.over ? ' over' : ''}`}
          onClick={() => { window.api.pickPhotos(true).then(p => { if (p.length) take(p) }).catch(e => setError(errorText(e))) }}>
          <Icon name={paths.length ? 'check' : 'addPhoto'} />
          <strong>{paths.length ? count(paths.length) : 'Choose photos'}</strong>
          <small>{paths.length ? 'Click or drag to choose others' : 'Or drag them here. All from the same folder.'}</small>
        </button>
        <div className="field-row">
          <label className="field">Total photos
            <input type="number" min={1} max={MAX_TOTAL} step={1} value={total} onChange={e => setTotal(e.target.value)} />
          </label>
          <label className="field">Crop per copy (%)
            <input type="number" min={MIN_CROP_PERCENT} max={MAX_CROP_PERCENT} step={0.1} value={percent} onChange={e => setPercent(e.target.value)} />
          </label>
        </div>
        {error || problem ? <p className="error" role="alert">{error || problem}</p>
          : paths.length > 0 && <p className="hint" role="status">{needed === 1 ? '1 copy' : `${needed} copies`} will be saved in the same folder. {rounds > 1
            ? `Each round crops a little more, up to ${most}%.` : ''} Your photos do not change.</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!paths.length || !!problem}>Create copies</button>
        </div>
      </form>
    </Modal>
  )
}
