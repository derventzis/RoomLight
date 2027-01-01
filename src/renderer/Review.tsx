import { useEffect, useRef, useState } from 'react'
import type { Apartment } from '../shared/types.ts'
import type { Settings } from '../shared/settings.ts'
import { hasCode } from '../shared/codes.ts'
import { photoNumber } from '../shared/order.ts'
import { thumb } from './App.tsx'
import { Icon } from './ui.tsx'

interface Props {
  apartment: Apartment
  settings: Settings | null
  onAddCode(): void
  onSave(asIs: boolean): void
  onOpen(photo: string): void
}

// Τελικός έλεγχος: οι φωτογραφίες με την τελική σειρά και μεγάλη προβολή αν μείνει ο δείκτης 1".
export function Review({ apartment, settings, onAddCode, onSave, onOpen }: Props) {
  const [big, setBig] = useState<string | null>(null)
  const timer = useRef(0)
  const { photos, ready, waiting } = apartment
  const excluded = new Set(apartment.noListing)
  const listed = ready?.listing ?? photos.filter(p => !excluded.has(p)).length
  const marked = ready ? ready.watermark > 0 : !!settings?.logo

  const leave = () => { clearTimeout(timer.current); setBig(null) }
  useEffect(() => () => clearTimeout(timer.current), [])

  const folder = (name: string, amount: number, about: string) => (
    <><Icon name="folder" /><strong>{name}</strong><output>{amount}</output><small>{about}</small></>
  )

  return (
    <div className="editor">
      <section className="stage">
        <ol className="grid">
          {photos.map((p, i) => (
            <li key={p} className={`sheet review${excluded.has(p) ? ' excluded' : ''}`}
              onMouseEnter={() => { leave(); timer.current = window.setTimeout(() => setBig(p), 1000) }}
              onMouseLeave={leave}>
              <button className="open" aria-label={`Open: ${p}`} onClick={() => onOpen(p)} />
              <strong className="number">{photoNumber(i, photos.length)}</strong>
              <img src={thumb(apartment, p)} alt={p} />
              {excluded.has(p) && <span className="tag">Not in listing</span>}
            </li>
          ))}
        </ol>
      </section>
      <aside className="tools export">
        <section>
          <h2>{waiting ? 'Done, waiting for its code' : ready ? 'Already finished' : 'What will be created'}</h2>
          {waiting && <p className="hint">The finished photos are in the apartment’s WIP folder. It moves to DONE when you add its property code.</p>}
          {ready && <p className="hint">The apartment’s folder already has all its finished photos.</p>}
          <ul className="tree">
            <li>{folder(apartment.address, photos.length, `Originals, inside ${apartment.region}`)}
              <ul>
                <li>{folder('INTERNET', photos.length, 'Edited')}
                  <ul><li>{folder('AGGELIA', listed, 'Edited and blurred')}</li></ul></li>
                {marked && (
                  <li>{folder('WATERMARK', photos.length, 'Edited, with logo')}
                    <ul><li>{folder('AGGELIA', listed, 'Edited and blurred, with logo')}</li></ul></li>
                )}
              </ul>
            </li>
          </ul>
          {!ready && !marked && <p className="hint">No logo has been uploaded, so the WATERMARK folder will not be created. You can upload one in Settings.</p>}
        </section>
        {settings?.exportDir && <section><h2>DONE folder</h2><p className="path">{settings.exportDir}</p></section>}
        <section className="commit">
          {waiting && <button className="primary" onClick={onAddCode}>Add code and move to DONE</button>}
          {ready && <>
            <button className="primary" onClick={() => onSave(true)}>Move to DONE as is</button>
            <p className="hint">To replace them with new ones made from the originals, use Save &amp; Export.</p>
          </>}
          <button className={ready || waiting ? '' : 'primary'} onClick={() => onSave(false)}>{waiting ? 'Save & Export again' : 'Save & Export'}</button>
          {!waiting && !ready && !apartment.exported && !hasCode(apartment.address) && <p className="hint">It stays in WIP, marked as done, until you add its property code.</p>}
          <p className="hint">Hover over a photo for a larger view, or click it to edit.</p>
        </section>
      </aside>
      {big !== null && (
        <div className="zoom"><img src={`${thumb(apartment, big)}&size=large`} alt={`Large view: ${big}`} /></div>
      )}
    </div>
  )
}
