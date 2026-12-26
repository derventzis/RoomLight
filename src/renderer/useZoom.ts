import { useEffect, useRef, useState } from 'react'

export const ZOOM = 2.5 // με ένα πάτημα του space ή διπλό κλικ
export const MAX_ZOOM = 10
const FIT = { zoom: 1, x: 0, y: 0 }
const TAP = 350 // ms: πιο σύντομο πάτημα του space = zoom, πιο μακρύ = μόνο το χεράκι

// Zoom με τη ροδέλα, το pinch ή ένα πάτημα του space. Μετακίνηση με το space πατημένο ή το μεσαίο κουμπί.
export function useZoom() {
  const viewer = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [hand, setHand] = useState(false)
  const [view, setState] = useState(FIT)
  const now = useRef(FIT) // η ροδέλα στέλνει πολλά events πριν από το επόμενο render
  const setView = (next: typeof FIT) => { now.current = next; setState(next) }
  const zoomed = view.zoom > 1
  const [dragging, setDragging] = useState(false)
  const last = useRef({ x: 0, y: 0 }) // τελευταία θέση του δείκτη
  const pressed = useRef<{ at: number; dragged: boolean } | null>(null)
  const from = useRef<{ x: number; y: number } | null>(null)

  // Η φωτογραφία δεν φεύγει πέρα από τις άκρες της προβολής.
  const clamp = (x: number, y: number, zoom: number) => {
    const limit = (v: number, size: number, room: number) => {
      const max = Math.max(0, (size * zoom - room) / 2)
      return Math.min(max, Math.max(-max, v))
    }
    const f = frame.current!, v = viewer.current!
    return { zoom, x: limit(x, f.offsetWidth, v.clientWidth), y: limit(y, f.offsetHeight, v.clientHeight) }
  }

  // Το σημείο κάτω από τον δείκτη μένει στη θέση του. Αν ο δείκτης είναι εκτός, zoom στο κέντρο.
  const zoomTo = (target: number, center = false) => {
    const zoom = Math.min(MAX_ZOOM, target)
    if (zoom < 1.02) { setView(FIT); return }
    const old = now.current
    const box = viewer.current!.getBoundingClientRect()
    const { x, y } = last.current
    const inside = !center && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    const cx = inside ? x - box.left - box.width / 2 : 0, cy = inside ? y - box.top - box.height / 2 : 0
    const k = zoom / old.zoom
    setView(clamp(cx - (cx - old.x) * k, cy - (cy - old.y) * k, zoom))
  }
  const toggle = () => zoomTo(zoomed ? 1 : ZOOM)
  const onZoomWheel = (e: React.WheelEvent) => {
    if (from.current) return
    last.current = { x: e.clientX, y: e.clientY }
    // Το pinch του touchpad έρχεται ως ctrl + μικρά βήματα.
    const step = Math.max(-0.25, Math.min(0.25, -e.deltaY * (e.ctrlKey ? 0.01 : 0.002)))
    zoomTo(now.current.zoom * Math.exp(step))
  }
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle

  useEffect(() => {
    const move = (e: PointerEvent) => { last.current = { x: e.clientX, y: e.clientY } }
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      e.preventDefault() // αλλιώς το space «πατάει» όποιο κουμπί έχει μείνει επιλεγμένο
      if (e.repeat || pressed.current) return
      pressed.current = { at: performance.now(), dragged: false }
      setHand(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      e.preventDefault()
      const press = pressed.current
      release()
      if (press && !press.dragged && performance.now() - press.at < TAP) toggleRef.current()
    }
    const release = () => {
      pressed.current = null
      from.current = null
      setHand(false)
      setDragging(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
    }
  }, [])

  // true = το κλικ/σύρσιμο ανήκει στο χεράκι και όχι στο εργαλείο.
  // free = δεν υπάρχει ενεργό εργαλείο, οπότε η μεγεθυμένη φωτογραφία σύρεται και χωρίς space.
  const onPanStart = (e: React.PointerEvent, free = false) => {
    if (e.button !== 1 && (e.button !== 0 || (!pressed.current && !(free && zoomed)))) return false
    if (pressed.current) pressed.current.dragged = true
    from.current = { x: e.clientX - now.current.x, y: e.clientY - now.current.y }
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    return true
  }
  const onPanMove = (e: React.PointerEvent) => {
    if (!from.current) return false
    if (zoomed) setView(clamp(e.clientX - from.current.x, e.clientY - from.current.y, now.current.zoom))
    return true
  }
  const onPanEnd = () => {
    if (!from.current) return false
    from.current = null
    setDragging(false)
    return true
  }

  return {
    viewer, frame, zoom: view.zoom, hand, dragging, toggle, zoomTo, onZoomWheel, onPanStart, onPanMove, onPanEnd,
    style: (zoomed ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, '--zoom': view.zoom } : {}) as React.CSSProperties
  }
}
