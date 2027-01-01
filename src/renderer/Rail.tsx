import type { Apartment } from '../shared/types.ts'
import { Brand, Icon, isMac, shortcut } from './ui.tsx'

export type View = 'all' | 'wip' | 'ready' | 'exported'
export const statusOf = (a: Apartment): Exclude<View, 'all'> => a.exported || a.waiting ? 'exported' : a.ready ? 'ready' : 'wip'

interface Props {
  items: Apartment[]
  view: View
  area: string | null
  onView(view: View): void
  onArea(area: string | null): void
  onNew(): void
  onCopies(): void
  onCodes(): void
  onHelp(): void
  onSettings(): void
  update: string | null // νέα έκδοση που περιμένει
  onUpdate(): void
}

const VIEWS = [['all', 'All apartments', 'grid'], ['wip', 'In progress', 'edited'], ['ready', 'Ready to move', 'next'], ['exported', 'Done', 'check']] as const

// Η πλαϊνή στήλη της αρχικής: κατάσταση και περιοχή φιλτράρουν μαζί.
export function Rail({ items, view, area, onView, onArea, onNew, onCopies, onCodes, onHelp, onSettings, update, onUpdate }: Props) {
  const inView = items.filter(a => view === 'all' || statusOf(a) === view)
  const areas = [...new Set(items.map(a => a.region))].sort((a, b) => a.localeCompare(b, 'el', { numeric: true }))
  return (
    <aside className="rail">
      <div className={isMac ? 'rail-top mac' : 'rail-top'}><Brand onDark /></div>
      <button className="primary" title={shortcut('N')} onClick={onNew}><Icon name="plus" />New apartment</button>
      <p className="hint">Or drag photos onto the list</p>
      <nav aria-label="Status">
        {VIEWS.map(([name, label, icon]) => {
          const amount = name === 'all' ? items.length : items.filter(a => statusOf(a) === name).length
          return (name !== 'ready' || amount > 0) && (
            <button key={name} aria-current={view === name} onClick={() => onView(name)}><Icon name={icon} /><span>{label}</span><small>{amount}</small></button>
          )
        })}
      </nav>
      {areas.length > 1 && <>
        <h2>Areas</h2>
        <nav className="areas" aria-label="Areas">
          {areas.map(name => (
            <button key={name} aria-current={area === name} title={area === name ? 'Show all areas' : undefined} onClick={() => onArea(area === name ? null : name)}>
              <span>{name}</span><small>{inView.filter(a => a.region === name).length}</small>
            </button>
          ))}
        </nav>
      </>}
      <div className="rail-end">
        {update && (
          <div className="update" role="status">
            <strong>Version {update} is available</strong>
            <button className="primary" onClick={onUpdate}>Update now</button>
          </div>
        )}
        <button title="Fill up a folder with slightly cropped copies" onClick={onCopies}><Icon name="copy" /><span>Cropped copies</span></button>
        <button title="Count the property codes in folder names" onClick={onCodes}><Icon name="hash" /><span>Count codes</span></button>
        <button aria-label="Settings" title={shortcut(',')} onClick={onSettings}><Icon name="settings" /><span>Settings</span></button>
        <button aria-label="Keyboard shortcuts" title="F1" onClick={onHelp}><Icon name="help" /><span>Shortcuts</span></button>
      </div>
    </aside>
  )
}
