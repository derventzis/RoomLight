import logoDark from './assets/logo-dark.png'
import logoLight from './assets/logo-light.png'
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'

// Εικονίδια 20×20, μόνο γραμμές, ώστε να ακολουθούν το χρώμα του κειμένου.
const ICONS = {
  calendar: 'M3.500 5h13v11.500h-13zM3.500 8.500h13M7 3v3.500M13 3v3.500',
  hash: 'M7.500 3l-2 14M14.500 3l-2 14M3.500 7.500h14M2.500 12.500h14',
  back: 'M12 4l-6 6 6 6', next: 'M8 4l6 6-6 6', plus: 'M10 4v12M4 10h12', close: 'M5 5l10 10M15 5L5 15',
  check: 'M4 10.5l4 4 8-9', search: 'M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11M13 13l4 4',
  settings: 'M3 6h7M14 6h3M12 4v4M3 14h3M10 14h7M8 12v4',
  addPhoto: 'M11 4H4.5A1.5 1.5 0 003 5.5v9A1.5 1.5 0 004.5 16h11a1.5 1.5 0 001.5-1.5V10M3.5 14l4-4 5 5.5M15.5 2.5v5M13 5h5',
  trash: 'M4 5.5h12M8 5V3.5h4V5M5.5 5.5l.7 11h7.6l.7-11M8.5 8.5v5M11.5 8.5v5',
  folder: 'M3 15.5v-11h5l2 2h7v9z', edited: 'M4 16l.8-3.2L13.5 4 16 6.500 7.200 15.200z',
  grid: 'M3.500 3.500h5v5h-5zM11.500 3.500h5v5h-5zM3.500 11.500h5v5h-5zM11.500 11.500h5v5h-5z',
  undo: 'M7 4L3.500 7.500 7 11M4 7.500h7.500a4.500 4.500 0 010 9H8', redo: 'M13 4l3.500 3.500L13 11M16 7.500H8.500a4.500 4.500 0 000 9H12',
  compare: 'M10 2.500v15M8 4.500H3.500v11H8M12 4.500h4.500v11H12',
  zoomIn: 'M9 3.500a5.500 5.500 0 100 11 5.500 5.500 0 000-11M13 13l4 4M9 6.700v4.600M6.700 9h4.600',
  zoomOut: 'M9 3.500a5.500 5.500 0 100 11 5.500 5.500 0 000-11M13 13l4 4M6.700 9h4.600',
  wand: 'M3.500 16.500l8-8M13.500 2.500v4M11.500 4.500h4M16 9v3M14.500 10.500h3M7 3.500v2.500M5.750 4.750h2.500',
  crop: 'M5.500 2v12.500H18M2 5.500h12.500V18', level: 'M2.500 12.500l15-5M4 16.500h12', lens: 'M4 4c2.500 1 9.500 1 12 0-1 2.500-1 9.500 0 12-2.500-1-9.500-1-12 0 1-2.500 1-9.500 0-12z',
  brush: 'M16.500 3.500l-7 7M9.500 10.500c-3-.5-4 1.500-4 3.500 0 1-1 2-2.500 2 4 1.500 8 0 7.500-4.500z',
  polygon: 'M4 6l8-2.500 4.500 6L12 16l-7-2z', eraser: 'M8 16.500L3.500 12l8-8.500 5 5-8 8M7.500 7.800l5 5M8 16.500h8.500',
  help: 'M10 2.500a7.500 7.500 0 100 15 7.500 7.500 0 000-15M7.800 8a2.200 2.200 0 114.400 0c0 1.500-2.200 1.700-2.200 3.300M10 14v.1',
  copy: 'M7.500 7.500h9v9h-9zM12.500 7.500v-4h-9v9h4', paste: 'M7 4.500H4.500v12h11v-12H13M7 3h6v3H7z',
  reset: 'M4 4v4h4M4.500 8A6.500 6.500 0 1110 16.500'
}
export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="glyph" viewBox="0 0 20 20" aria-hidden="true"><path d={ICONS[name]} /></svg>
)

export const Brand = ({ onDark }: { onDark?: boolean }) => (
  <h1 className="brand">
    <picture>
      <source media={onDark ? 'all' : '(prefers-color-scheme: dark)'} srcSet={logoDark} />
      <img src={logoLight} alt="RoomLight" />
    </picture>
  </h1>
)

export function TitleBar({ left, center, right }: { left: ReactNode; center?: ReactNode; right?: ReactNode }) {
  return (
    <header className="titlebar">
      <div className="lead">{left}</div>
      <div className="middle">{center}</div>
      <div className="trail">{right}</div>
    </header>
  )
}

// Το <dialog> του browser κρατάει μόνο του την εστίαση μέσα στο παράθυρο.
export function Modal({ children, label, onClose }: { children: ReactNode; label: string; onClose?(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={label} onCancel={e => { e.preventDefault(); onClose?.() }}
      onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose?.() } }}>{children}</dialog>
  )
}

interface SliderProps {
  label: string
  value: number
  min: number
  max: number
  step?: number
  text?: string
  disabled?: boolean
  onChange(value: number): void
  onReset?(): void
}

// Όταν το 0 είναι στη μέση, η μπάρα γεμίζει από εκεί: φαίνεται αμέσως προς τα πού άλλαξε η ρύθμιση.
export function Slider({ label, value, min, max, step = 1, text, disabled, onChange, onReset }: SliderProps) {
  const at = (v: number) => (v - min) / (max - min)
  const origin = at(Math.max(min, 0)), now = at(value)
  const style = { '--from': Math.min(origin, now), '--to': Math.max(origin, now) } as CSSProperties
  return (
    <label className="slider" title={onReset && 'Double-click to reset'}>
      <span>{label}<em aria-hidden="true">{text ?? value}</em></span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} style={style}
        aria-label={label} onChange={e => onChange(Number(e.target.value))} onDoubleClick={onReset} />
    </label>
  )
}

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')

// Φωτογραφίες (ή ολόκληρος φάκελος) που σύρονται από τον Explorer ή τον Finder.
export function useFileDrop(onPaths: (paths: string[]) => void, onError: (e: unknown) => void) {
  const [over, setOver] = useState(false)
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault(); e.stopPropagation()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) },
      onDrop: (e: DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault(); e.stopPropagation()
        setOver(false)
        Promise.all([...e.dataTransfer.files].map(f => window.api.dropped(f)))
          .then(lists => {
            const paths = lists.flat()
            if (!paths.length) throw new Error('No photos found. JPG, PNG, WebP and TIFF are supported.')
            onPaths(paths)
          }).catch(onError)
      }
    }
  }
}

// Ctrl στα Windows, ⌘ στο macOS.
export const isMac = navigator.userAgent.includes('Mac')
export const shortcut = (key: string) => isMac ? `⌘${key}` : `Ctrl+${key}`
export const withCommand = (e: KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey) && !e.altKey
export const count = (n: number) => n === 1 ? '1 photo' : `${n} photos`
