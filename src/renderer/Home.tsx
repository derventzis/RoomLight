import { useState } from 'react'
import type { Apartment } from '../shared/types.ts'
import { suggestRegions } from '../shared/match.ts'
import { statusOf, type View } from './Rail.tsx'
import { thumb } from './App.tsx'
import { Icon, count, useFileDrop } from './ui.tsx'

interface Props {
  items: Apartment[]
  query: string
  view: View
  area: string | null
  onOpen(id: string): void
  onCreate(paths: string[]): void
  onAddCode(a: Apartment): void
  onMoveReady(ids: string[]): void
  onError(e: unknown): void
}

// Με τη σειρά που έχουν και στον Explorer: περιοχή και μετά οδός.
export const byPlace = (a: Apartment, b: Apartment) =>
  a.region.localeCompare(b.region, 'el', { numeric: true }) || a.address.localeCompare(b.address, 'el', { numeric: true })

// Όσες ομάδες έκλεισε ο χρήστης μένουν κλειστές και την επόμενη φορά.
const CLOSED = 'closedGroups'
const readClosed = (): string[] => { try { return JSON.parse(localStorage.getItem(CLOSED) ?? '[]') } catch { return [] } }

// Δύο ομάδες, όπως η ομαδοποίηση του file explorer: όσα είναι σε εξέλιξη και τα τελειωμένα.
// Στα τελειωμένα πρώτα όσα περιμένουν κωδικό: βρίσκονται ακόμη στο WIP.
// Ανάμεσά τους όσα του WIP έχουν ήδη έτοιμες φωτογραφίες και περιμένουν μόνο τη μεταφορά στον DONE.
export function Home({ items, query, view, area, onOpen, onCreate, onAddCode, onMoveReady, onError }: Props) {
  const drop = useFileDrop(onCreate, onError)
  const [closed, setClosed] = useState(readClosed)
  // Στην αναζήτηση ανοίγουν όλες, αλλιώς ένα αποτέλεσμα θα έμενε κρυμμένο.
  const group = (name: string) => ({
    className: `group-${name}`, open: !!query || view !== 'all' || !closed.includes(name),
    onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => {
      const { open } = e.currentTarget
      if (query || view !== 'all' || open !== closed.includes(name)) return
      const next = open ? closed.filter(g => g !== name) : [...closed, name]
      setClosed(next)
      localStorage.setItem(CLOSED, JSON.stringify(next))
    }
  })
  // Ίδιο ταίριασμα με τις περιοχές: χωρίς τόνους και με greeklish.
  // Η αναζήτηση κοιτάει παντού, όποιο φίλτρο κι αν είναι ανοιχτό.
  const found = items.filter(a => query || ((view === 'all' || statusOf(a) === view) && (!area || a.region === area)))
    .filter(a => suggestRegions(query, [`${a.address} ${a.region}`]).length > 0)
    .sort(byPlace)
  const wip = found.filter(a => statusOf(a) === 'wip')
  const ready = found.filter(a => a.ready)
  const waiting = found.filter(a => a.waiting), exported = found.filter(a => a.exported)

  const shows = (name: View) => !query && (view === 'all' || view === name)

  const tile = (a: Apartment) => {
    const edited = a.photos.filter(p => a.edits?.[p]).length
    return (
      <button key={a.id} className={`home-tile${a.exported ? ' exported' : ''}`} onClick={() => onOpen(a.id)}>
        <span className="cover">
          {a.photos.length > 0 ? <img src={thumb(a, a.photos[0])} alt="" loading="lazy" /> : <Icon name="addPhoto" />}
          {a.ready && <span className="ready-tag">Ready</span>}
          {statusOf(a) === 'wip' && edited > 0 && <i className="lit" style={{ width: `${100 * edited / a.photos.length}%` }} />}
          {a.waiting && <span className="code-tag">Needs code</span>}
          {(a.exported || a.waiting) && <span className="done" title="Done"><Icon name="check" /></span>}
        </span>
        <strong>{a.address}</strong>
        <small>{a.region}, {!a.photos.length ? 'no photos yet' : statusOf(a) !== 'exported' && edited > 0 ? `${edited} of ${a.photos.length} edited` : count(a.photos.length)}</small>
      </button>
    )
  }

  return (
    <main className={`home${drop.over ? ' dropping' : ''}`} {...drop.handlers}>
      {!items.length ? (
        <button className="empty" onClick={() => onCreate([])}>
          <Icon name="addPhoto" />
          <strong>Start with your first apartment</strong>
          <span>Click to create it, or drag its photos here.</span>
        </button>
      ) : !found.length && !shows('wip') ? (
        <p className="nothing">{query ? `No apartments match “${query}”.` : 'No apartments here.'}</p>
      ) : <>
        {(wip.length > 0 || shows('wip')) && (
          <details {...group('wip')}>
            <summary><Icon name="next" />In progress <span>{wip.length}</span></summary>
            {wip.length ? <div className="covers">{wip.map(tile)}</div> : <p className="hint">Nothing in progress{area && ` in ${area}`}.</p>}
          </details>
        )}
        {ready.length > 0 && (
          <details {...group('ready')}>
            <summary><Icon name="next" />Ready to move to DONE <span>{ready.length}</span></summary>
            <button className="move-all" onClick={() => onMoveReady(ready.map(a => a.id))}>
              {ready.length === 1 ? 'Move it to DONE' : `Move all ${ready.length} to DONE`}
            </button>
            <div className="covers">{ready.map(tile)}</div>
          </details>
        )}
        {waiting.length + exported.length > 0 && (
          <details {...group('exported')}>
            <summary><Icon name="next" />Done <span>{waiting.length + exported.length}</span></summary>
            <div className="covers">
              {waiting.map(a => (
                <div key={a.id} className="waiting">
                  {tile(a)}
                  <button aria-label={`Add code: ${a.address}`} onClick={() => onAddCode(a)}><Icon name="hash" />Add code</button>
                </div>
              ))}
              {exported.map(tile)}
            </div>
          </details>
        )}
      </>}
    </main>
  )
}
