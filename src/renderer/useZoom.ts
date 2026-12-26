import { useEffect, useRef, useState } from 'react'

export const ZOOM = 2.5
const TAP = 350 // ms: πιο σύντομο πάτημα του space = zoom, πιο μακρύ = μόνο το χεράκι

// Zoom με ένα πάτημα του space και μετακίνηση με το space πατημένο.
export function useZoom() {
  const viewer = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [zoomed, setZoomed] = useState(false)
  const [hand, setHand] = useState(false)
  const [pan, setPan] = useState({ x: 0, y: 0 })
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
    return { x: limit(x, f.offsetWidth, v.clientWidth), y: limit(y, f.offsetHeight, v.clientHeight) }
  }

  const toggle = (center = false) => {
    if (zoomed) { setZoomed(false); setPan({ x: 0, y: 0 }); return }
    // Το σημείο κάτω από τον δείκτη μένει στη θέση του. Αν ο δείκτης είναι εκτός, zoom στο κέντρο.
    const box = frame.current!.getBoundingClientRect()
    const { x, y } = last.current
    const inside = !center && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    setPan(inside ? clamp((x - box.left - box.width / 2) * (1 - ZOOM), (y - box.top - box.height / 2) * (1 - ZOOM), ZOOM)
      : { x: 0, y: 0 })
    setZoomed(true)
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
    if (e.button !== 0 || (!pressed.current && !(free && zoomed))) return false
    if (pressed.current) pressed.current.dragged = true
    from.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    return true
  }
  const onPanMove = (e: React.PointerEvent) => {
    if (!from.current) return false
    if (zoomed) setPan(clamp(e.clientX - from.current.x, e.clientY - from.current.y, ZOOM))
    return true
  }
  const onPanEnd = () => {
    if (!from.current) return false
    from.current = null
    setDragging(false)
    return true
  }

  return {
    viewer, frame, zoom: zoomed ? ZOOM : 1, hand, dragging, toggle, onPanStart, onPanMove, onPanEnd,
    style: (zoomed ? { transform: `translate(${pan.x}px, ${pan.y}px) scale(${ZOOM})`, '--zoom': ZOOM } : {}) as React.CSSProperties
  }
}
