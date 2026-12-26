import { useState } from 'react'
import type { Apartment } from '../shared/types.ts'
import { move, photoNumber } from '../shared/order.ts'
import { thumb } from './App.tsx'
import { Icon } from './ui.tsx'

const ROOMS = ['Living room', 'Kitchen + Dining room', 'Bedroom 1 (Main)', 'Balcony / Pool', 'Bathroom', 'Bedroom 2',
  'Bathroom 2', 'Shared areas, storage, parking']

// Κλικ στον αριθμό και πληκτρολόγηση του νέου: πιο γρήγορο από το σύρσιμο όταν η θέση είναι μακριά.
function Place({ index, total, name, onPlace }: { index: number; total: number; name: string; onPlace(to: number): void }) {
  const [text, setText] = useState<string | null>(null)
  if (text === null) return (
    <button className="number" title="Click to type a new number" aria-label={`Number ${index + 1}, change: ${name}`} onClick={() => setText('')}>{photoNumber(index, total)}</button>
  )
  const apply = () => { setText(null); if (Number(text)) onPlace(Math.min(total, Number(text)) - 1) }
  return (
    <input className="number" autoFocus inputMode="numeric" aria-label={`New number for ${name}`} placeholder={photoNumber(index, total)} value={text}
      onChange={e => setText(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={apply}
      onKeyDown={e => { if (e.key === 'Enter') apply(); else if (e.key === 'Escape') setText(null) }} />
  )
}

interface Props {
  apartment: Apartment
  onReorder(photos: string[]): void
  onListing(photo: string, excluded: boolean): void
  onOpen(photo: string): void
}

export function Numbering({ apartment, onReorder, onListing, onOpen }: Props) {
  const [dragged, setDragged] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const { photos } = apartment

  const place = (photo: string, to: number) => {
    const from = photos.indexOf(photo)
    if (from !== to && to >= 0 && to < photos.length) onReorder(move(photos, from, to))
  }
  const excluded = new Set(apartment.noListing)
  const end = () => { setDragged(null); setOver(null) }

  return (
    <div className="numbering">
      <div className="guide">
        <p>Drag the photos into the right order, or click a number to type a new one:</p>
        <ol>{ROOMS.map(room => <li key={room}>{room}</li>)}</ol>
      </div>
      <ol className="grid">
        {photos.map((p, i) => (
          <li key={p} draggable
            className={`sheet${p === dragged ? ' dragged' : ''}${p === over && dragged && p !== dragged ? photos.indexOf(dragged) < i ? ' after' : ' ahead' : ''}${excluded.has(p) ? ' excluded' : ''}`}
            onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p); setDragged(p) }}
            onDragOver={e => { if (dragged) { e.preventDefault(); setOver(p) } }}
            onDrop={e => { e.preventDefault(); if (dragged) place(dragged, i); end() }}
            onDragEnd={end}>
            <Place index={i} total={photos.length} name={p} onPlace={to => place(p, to)} />
            <img src={thumb(apartment, p)} alt={p} draggable={false} title="Double-click to open" onDoubleClick={() => onOpen(p)} />
            <div className="moves">
              <label className="exclude" title="When ticked, the photo is left out of the AGGELIA folders">
                <input type="checkbox" checked={excluded.has(p)} aria-label={`Not in listing: ${p}`}
                  onChange={e => onListing(p, e.target.checked)} />
                Not in listing
              </label>
              <button className="icon" aria-label={`Move earlier: ${p}`} disabled={i === 0} onClick={() => place(p, i - 1)}><Icon name="back" /></button>
              <button className="icon" aria-label={`Move later: ${p}`} disabled={i === photos.length - 1} onClick={() => place(p, i + 1)}><Icon name="next" /></button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
