import type { Apartment } from '../shared/types.ts'
import { suggestRegions } from '../shared/match.ts'
import { thumb } from './App.tsx'
import { Icon, count, shortcut, useFileDrop } from './ui.tsx'

interface Props {
  items: Apartment[]
  query: string
  onOpen(id: string): void
  onCreate(paths: string[]): void
  onMoveReady(ids: string[]): void
  onError(e: unknown): void
}

// Δύο ομάδες, όπως η ομαδοποίηση του file explorer: όσα είναι σε εξέλιξη και τα exported.
// Ανάμεσά τους όσα του WIP έχουν ήδη έτοιμες φωτογραφίες και περιμένουν μόνο τη μεταφορά στον DONE.
export function Home({ items, query, onOpen, onCreate, onMoveReady, onError }: Props) {
  const drop = useFileDrop(onCreate, onError)
  // Ίδιο ταίριασμα με τις περιοχές: χωρίς τόνους και με greeklish.
  const found = items.filter(a => suggestRegions(query, [`${a.address} ${a.region}`]).length > 0)
  // Με τη σειρά που έχουν και στον Explorer: περιοχή και μετά οδός.
    .sort((a, b) => a.region.localeCompare(b.region, 'el', { numeric: true }) || a.address.localeCompare(b.address, 'el', { numeric: true }))
  const wip = found.filter(a => !a.exported && !a.ready)
  const ready = found.filter(a => a.ready)
  const exported = found.filter(a => a.exported)

  const tile = (a: Apartment) => {
    const edited = a.photos.filter(p => a.edits?.[p]).length
    return (
      <button key={a.id} className={`home-tile${a.exported ? ' exported' : ''}`} onClick={() => onOpen(a.id)}>
        <span className="cover">
          {a.photos.length > 0 ? <img src={thumb(a, a.photos[0])} alt="" loading="lazy" /> : <Icon name="addPhoto" />}
          {a.ready && <span className="ready-tag">Ready</span>}
          {a.exported && <span className="done" title="Done"><Icon name="check" /></span>}
        </span>
        <strong>{a.address}</strong>
        <span>{a.region}</span>
        <small>{a.photos.length ? count(a.photos.length) : 'No photos yet'}{!a.exported && edited > 0 && `, ${edited} edited`}</small>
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
      ) : !found.length ? (
        <p className="nothing">No apartments match “{query}”.</p>
      ) : <>
        {(wip.length > 0 || !query) && (
          <details open className="group-wip">
            <summary><Icon name="next" />In progress <span>{wip.length}</span></summary>
            <div className="covers">
              {wip.map(tile)}
              {!query && (
                <button className="home-tile add" title={shortcut('N')} onClick={() => onCreate([])}>
                  <span className="cover"><Icon name="plus" /></span>
                  <strong>New apartment</strong>
                  <span>Click or drag photos</span>
                </button>
              )}
            </div>
          </details>
        )}
        {ready.length > 0 && (
          <details open className="group-ready">
            <summary><Icon name="next" />Ready to move to DONE <span>{ready.length}</span></summary>
            <button className="move-all" onClick={() => onMoveReady(ready.map(a => a.id))}>
              {ready.length === 1 ? 'Move it to DONE' : `Move all ${ready.length} to DONE`}
            </button>
            <div className="covers">{ready.map(tile)}</div>
          </details>
        )}
        {exported.length > 0 && (
          <details open className="group-exported">
            <summary><Icon name="next" />Done <span>{exported.length}</span></summary>
            <div className="covers">{exported.map(tile)}</div>
          </details>
        )}
      </>}
    </main>
  )
}
