import { useEffect, useMemo, useRef, useState } from 'react'
import { dragCrop, render, sourceToView, viewToSource, type Crop, type Edit, type Handle, type Pixels } from '../shared/edit.ts'
import { applyBlur, MAX_RADIUS, simplify, type Op, type Point } from '../shared/retouch.ts'
import { MAX_ZOOM, useZoom } from './useZoom.ts'
import { Icon, isMac, withCommand } from './ui.tsx'

export type Tool = 'none' | 'crop' | 'brush' | 'polygon' | 'remove'

interface Props {
  id: string
  photo: string
  edit: Edit
  tool: Tool
  brush: number // ακτίνα ως ποσοστό της μεγάλης πλευράς της προβολής
  compare: boolean // δείχνει τη φωτογραφία χωρίς φως και blur, στο ίδιο κάδρο
  ratio: number // 0 = ελεύθερο, αλλιώς πλάτος/ύψος
  onBrushStep(steps: number): void // ροδέλα: +1 μεγαλύτερο πινέλο, -1 μικρότερο
  onSize(size: { width: number; height: number }): void
  onCrop(crop: Crop): void
  onOps(ops: Op[]): void
  onError(e: unknown): void
}

const CORNERS: Handle[] = ['nw', 'ne', 'sw', 'se']
const EDGES: Handle[] = ['n', 's', 'e', 'w']
const DRAG = 6 // px στην οθόνη: πιο μικρή κίνηση με πατημένο κλικ μετράει ως απλό κλικ
const CLOSE = 14 // px από το πρώτο σημείο: κλείνει το σχήμα
const DENSE = 24 // σχήματα με περισσότερα σημεία έχουν μικρότερες κουκκίδες
const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 }

export function PhotoView({ id, photo, edit, tool, brush, compare, ratio, onBrushStep, onSize, onCrop, onOps, onError }: Props) {
  const wheel = useRef(0)
  const zoom = useZoom()
  const [normal, setSource] = useState<Pixels | null>(null)
  const [sharpened, setSharpened] = useState<{ key: string; pixels: Pixels } | null>(null)
  const [loaded, setLoaded] = useState('')
  const [view, setView] = useState({ width: 4, height: 3 })
  const [stroke, setStroke] = useState<Point[]>([]) // σε συντεταγμένες προβολής 0..1
  const [draft, setDraft] = useState<Point[]>([])
  const drafts = useRef<Point[][]>([]) // προηγούμενες μορφές του draft, για αναίρεση ανά κλικ ή σύρσιμο
  const trace = useRef<{ before: Point[]; points: Point[]; free: boolean } | null>(null)
  const [cursor, setCursor] = useState<Point | null>(null)
  const [moved, setMoved] = useState<{ op: number; point: number; to: Point } | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ handle: Handle; x: number; y: number; start: Crop } | null>(null)
  const painting = useRef<Point[] | null>(null)
  const cropping = tool === 'crop'
  const ops = edit.retouch ?? []

  // Νέα προεπισκόπηση από το main μόνο όταν αλλάζουν οι αφαιρέσεις.
  const removes = ops.filter(o => o.kind === 'remove')
  const removeKey = JSON.stringify(removes)
  useEffect(() => {
    let alive = true
    window.api.preview(id, photo, removes).then(p => {
      if (!alive) return
      setSource(p)
      setLoaded(removeKey)
      onSize({ width: p.width, height: p.height })
    }, onError)
    return () => { alive = false }
  }, [id, photo, removeKey])
  const working = !!normal && loaded !== removeKey

  const zoomed = zoom.zoom > 1
  useEffect(() => {
    if (!zoomed || sharpened?.key === removeKey) return
    let alive = true
    window.api.preview(id, photo, removes, true).then(pixels => { if (alive) setSharpened({ key: removeKey, pixels }) }, onError)
    return () => { alive = false }
  }, [zoomed, removeKey])
  const source = zoomed && sharpened?.key === removeKey ? sharpened.pixels : normal

  const blurKey = JSON.stringify([edit.blur, ops.filter(o => o.kind !== 'remove')])
  const blurred = useMemo(() => source && applyBlur(source, ops, edit.blur), [source, blurKey])

  // Όσο γίνεται crop δείχνουμε ολόκληρο το κάδρο με το πλαίσιο από πάνω.
  const framed = cropping ? { ...edit, crop: null } : edit
  const shown = compare ? { ...framed, brightness: 0, contrast: 0, highlights: 0, shadows: 0 } : framed
  const base = compare ? source : blurred
  const key = JSON.stringify({ ...shown, retouch: undefined, blur: undefined })

  useEffect(() => {
    if (!base) return
    const frame = requestAnimationFrame(() => {
      const out = render(base, shown)
      const el = canvas.current!
      el.width = out.width
      el.height = out.height
      el.getContext('2d')!.putImageData(new ImageData(out.data, out.width, out.height), 0, 0)
      setView({ width: out.width, height: out.height })
    })
    return () => cancelAnimationFrame(frame)
  }, [base, key])

  useEffect(() => { setDraft([]); drafts.current = []; trace.current = null; setStroke([]); painting.current = null; setMoved(null) }, [tool])

  const long = Math.max(view.width, view.height)
  const toSource = (p: Point) => viewToSource(shown, source!.width, source!.height, p)
  const toView = (p: Point) => sourceToView(shown, source!.width, source!.height, p)
  const at = (e: { clientX: number; clientY: number }): Point => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height }
  }

  // Η ακτίνα του πινέλου όπως φαίνεται στην οθόνη, μεταφρασμένη στην αρχική φωτογραφία.
  const sourceRadius = (p: Point) => {
    const a = toSource(p), b = toSource({ x: p.x + brush * long / view.width, y: p.y })
    const { width, height } = source!
    return Math.min(MAX_RADIUS, Math.hypot((b.x - a.x) * width, (b.y - a.y) * height) / Math.max(width, height))
  }

  const closeDraft = (points = draft) => {
    if (points.length < 3) return
    onOps([...ops, { kind: 'polygon', points: points.map(toSource), r: 0 }])
    setDraft([])
    drafts.current = []
  }
  const inPhoto = (p: Point): Point => ({ x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) })
  // Απόσταση σε pixel της οθόνης, άρα με zoom η σχεδίαση γίνεται πιο λεπτομερής.
  const apart = (a: Point, b: Point) => {
    const box = canvas.current!.getBoundingClientRect()
    return Math.hypot((a.x - b.x) * box.width, (a.y - b.y) * box.height)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tool !== 'polygon') return
      if (e.key === 'Enter') { e.preventDefault(); closeDraft(); return }
      if (!draft.length) return
      // Όσο σχεδιάζεται σχήμα, Escape και αναίρεση αφορούν μόνο αυτό και όχι το εργαλείο ή τη φωτογραφία.
      const undo = e.code === 'Backspace' || (withCommand(e) && !e.shiftKey && e.code === 'KeyZ')
      if (!undo && e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      trace.current = null
      setDraft(undo ? drafts.current.pop() ?? [] : [])
      if (!undo) drafts.current = []
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const onDown = (e: React.PointerEvent) => {
    if (!source) return
    if (!painting.current && !trace.current && !moved && zoom.onPanStart(e, tool === 'none')) return
    if (e.button !== 0) return
    const target = e.target as SVGElement | HTMLElement
    if (cropping) {
      const handle = target.dataset.handle as Handle | undefined
      if (!handle) return
      drag.current = { handle, x: e.clientX, y: e.clientY, start: edit.crop ?? FULL }
    } else if (tool === 'polygon') {
      const { op, point } = target.dataset
      if (op !== undefined) setMoved({ op: Number(op), point: Number(point), to: at(e) })
      else {
        const p = at(e)
        if (draft.length > 2 && apart(p, draft[0]) < CLOSE) { closeDraft(); return }
        drafts.current.push(draft)
        trace.current = { before: draft, points: [p], free: false }
        setDraft([...draft, p])
      }
    } else if ((tool === 'brush' || tool === 'remove') && !working) {
      painting.current = [at(e)]
      setStroke(painting.current)
    } else return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onMove = (e: React.PointerEvent) => {
    if (!source || zoom.onPanMove(e)) return
    if (tool === 'brush' || tool === 'remove') {
      setCursor(at(e))
      if (painting.current) {
        painting.current = [...painting.current, at(e)]
        setStroke(painting.current)
      }
    }
    const t = trace.current
    if (t) {
      // Το ποντίκι δίνει πιο πολλές θέσεις από όσα events φτάνουν εδώ. Χωρίς αυτές οι καμπύλες γωνιάζουν.
      for (const c of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) {
        const p = inPhoto(at(c))
        if (apart(p, t.points[t.points.length - 1]) < (t.free ? 2 : DRAG)) continue
        t.free = true
        t.points.push(p)
      }
      if (t.free) setDraft([...t.before, ...t.points])
      return
    }
    if (moved) setMoved({ ...moved, to: at(e) })
    const d = drag.current
    if (!d) return
    const box = canvas.current!.getBoundingClientRect()
    const locked = ratio ? ratio * source.height / source.width : null
    onCrop(dragCrop(d.start, d.handle, (e.clientX - d.x) / box.width, (e.clientY - d.y) / box.height, locked))
  }

  const onUp = () => {
    if (zoom.onPanEnd()) return
    drag.current = null
    const t = trace.current
    if (t) {
      trace.current = null
      if (!t.free) return
      const box = canvas.current!.getBoundingClientRect()
      const next = [...t.before, ...simplify(t.points, box.width, box.height, 1)]
      // Αν η γραμμή γύρισε στην αρχή της, το σχήμα κλείνει μόνο του. Αλλιώς συνεχίζεται με κλικ ή νέο σύρσιμο.
      if (next.length > 3 && apart(next[next.length - 1], next[0]) < CLOSE) closeDraft(next.slice(0, -1))
      else setDraft(next)
      return
    }
    const points = painting.current
    if (points && (tool === 'brush' || tool === 'remove')) {
      painting.current = null
      setStroke([])
      onOps([...ops, { kind: tool, points: points.map(toSource), r: sourceRadius(points[0]) }])
    }
    if (moved) {
      onOps(ops.map((o, i) => i !== moved.op ? o
        : { ...o, points: o.points.map((p, j) => j === moved.point ? toSource(moved.to) : p) }))
      setMoved(null)
    }
  }

  // Η ροδέλα του ποντικιού δίνει ~100 ανά «κλικ», το touchpad πολλά μικρά: μαζεύονται.
  const onWheel = (e: React.WheelEvent) => {
    if (painting.current || trace.current || moved || drag.current) return
    if (e.ctrlKey || (tool !== 'brush' && tool !== 'remove')) { zoom.onZoomWheel(e); return }
    wheel.current -= e.deltaY
    const steps = Math.trunc(wheel.current / 50)
    if (!steps) return
    wheel.current = 0
    onBrushStep(Math.sign(steps))
  }

  const percent = (v: number) => `${v * 100}%`
  const px = (p: Point) => `${p.x * view.width},${p.y * view.height}`
  const crop = edit.crop ?? FULL
  const wheelZooms = tool !== 'brush' && tool !== 'remove'
  const dot = long / 130 / zoom.zoom
  const dotOf = (points: Point[]) => points.length > DENSE ? dot / 2 : dot

  return (
    <div ref={zoom.viewer} onWheel={onWheel} className={`viewer${zoom.hand ? ' hand' : ''}${zoom.dragging ? ' dragging' : ''}${zoomed && tool === 'none' ? ' free' : ''}`}>
      {!source && <p className="hint">Loading…</p>}
      {compare && <span className="before">Before</span>}
      {source && (
        <div className="zoomer" role="group" aria-label="Zoom">
          <button className="icon" disabled={!zoomed} aria-label="Zoom out" title="Zoom out" onClick={() => zoom.zoomTo(zoom.zoom / 1.5, true)}><Icon name="zoomOut" /></button>
          <button className="level" title="Fit the photo (space)" onClick={() => zoom.zoomTo(1, true)}>{zoomed ? `${Math.round(zoom.zoom * 100)}%` : 'Fit'}</button>
          <button className="icon" disabled={zoom.zoom >= MAX_ZOOM} aria-label="Zoom in" title={`Zoom in (${wheelZooms ? '' : isMac ? '⌃ + ' : 'Ctrl + '}scroll)`} onClick={() => zoom.zoomTo(zoom.zoom * 1.5, true)}><Icon name="zoomIn" /></button>
        </div>
      )}
      <div ref={zoom.frame} style={zoom.style} className="frame" hidden={!source} onPointerDown={onDown} onPointerMove={onMove}
        onDoubleClick={() => tool === 'none' && zoom.toggle()} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setCursor(null)}>
        <canvas ref={canvas} />
        {cropping && (
          <div className="cropbox" data-handle="move"
            style={{ left: percent(crop.x), top: percent(crop.y), width: percent(crop.w), height: percent(crop.h) }}>
            {(ratio ? CORNERS : [...CORNERS, ...EDGES]).map(h => <i key={h} data-handle={h} className={h} />)}
          </div>
        )}
        {source && (tool === 'brush' || tool === 'remove' || tool === 'polygon') && (
          <svg className="overlay painting" viewBox={`0 0 ${view.width} ${view.height}`} preserveAspectRatio="none">
            {stroke.length > 0 && (
              <polyline className="stroke" style={{ strokeWidth: 2 * brush * long }}
                points={(stroke.length > 1 ? stroke : [stroke[0], stroke[0]]).map(px).join(' ')} />
            )}
            {cursor && !zoom.hand && tool !== 'polygon' && (
              <circle className="cursor" cx={cursor.x * view.width} cy={cursor.y * view.height} r={brush * long} />
            )}
            {tool === 'polygon' && ops.map((o, i) => {
              if (o.kind !== 'polygon') return null
              const points = o.points.map((p, j) => moved?.op === i && moved.point === j ? moved.to : toView(p))
              return (
                <g key={i} className={points.length > DENSE ? 'dense' : undefined}>
                  <polygon points={points.map(px).join(' ')} />
                  {points.map((p, j) => (
                    <circle key={j} className="dot" data-op={i} data-point={j} r={dotOf(points)} cx={p.x * view.width} cy={p.y * view.height} />
                  ))}
                </g>
              )
            })}
            {draft.length > 0 && <polyline points={draft.map(px).join(' ')} />}
            {draft.map((p, i) => (i === 0 || (!trace.current?.free && draft.length <= DENSE)) && <circle key={i} className="dot" r={dot} cx={p.x * view.width} cy={p.y * view.height} />)}
          </svg>
        )}
        {working && <div className="working">Removing…</div>}
      </div>
    </div>
  )
}
