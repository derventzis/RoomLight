import { useEffect, useRef, useState } from 'react'
import type { Apartment } from '../shared/types.ts'
import { AUTO_LENS, MAX_STRAIGHTEN, NEUTRAL, centeredCrop, sanitize, type Edit } from '../shared/edit.ts'
import { errorText, thumb } from './App.tsx'
import { PhotoView, type Tool } from './PhotoView.tsx'
import { DEFAULT_BLUR, MAX_BLUR, type Op } from '../shared/retouch.ts'
import { Numbering } from './Numbering.tsx'
import { toggle } from '../shared/order.ts'
import { Review } from './Review.tsx'
import type { Settings } from '../shared/settings.ts'
import { Icon, Slider, TitleBar, isMac, shortcut, useFileDrop, withCommand } from './ui.tsx'

interface Props {
  apartment: Apartment
  settings: Settings | null
  onChange(next: Apartment): void
  onMessage(text: string): void
  onSaveAndExit(asIs: boolean): void // asIs: οι έτοιμες φωτογραφίες του φακέλου μένουν όπως είναι
  onHome(): void
  onAddPhotos(paths?: string[]): Promise<void> // χωρίς paths ανοίγει παράθυρο επιλογής
  onRemove(): Promise<void>
  onOpenFolder(): void
}

const TABS = [['light', 'Light & Crop'], ['blur', 'Blur & Remove'], ['order', 'Numbering'], ['save', 'Save & Export']] as const
const RATIOS = [['Free', 0], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9]] as const

export function LightCrop({ apartment, settings, onChange, onMessage, onSaveAndExit, onHome, onAddPhotos, onRemove, onOpenFolder }: Props) {
  const [selected, setSelected] = useState<string | null>(null)
  const [edit, setEdit] = useState<Edit>(NEUTRAL)
  const [tab, setTab] = useState<'light' | 'blur' | 'order' | 'save'>(apartment.ready ? 'save' : 'light')
  const [tool, setTool] = useState<Tool>('none')
  const [brush, setBrush] = useState(3) // % της μεγάλης πλευράς της προβολής
  const cropping = tool === 'crop'
  const [ratio, setRatio] = useState(0)
  const [size, setSize] = useState({ width: 4, height: 3 })
  const [busy, setBusy] = useState(false)
  const pending = useRef<{ photo: string; edit: Edit; timer: number } | null>(null)
  const [compare, setCompare] = useState(false)
  // Αναίρεση και επανάληψη για την ανοιχτή φωτογραφία, όσο μένει ανοιχτή.
  const [history, setHistory] = useState<{ past: Edit[]; future: Edit[] }>({ past: [], future: [] })
  const lastKey = useRef('')
  const strip = useRef<HTMLDivElement>(null)
  const saving = useRef<Promise<void>>(Promise.resolve())

  const report = (e: unknown) => onMessage(errorText(e))

  // Η αποθήκευση γίνεται λίγο μετά την τελευταία κίνηση, όχι σε κάθε βήμα του slider.
  const flush = () => {
    const job = pending.current
    if (job) {
      pending.current = null
      clearTimeout(job.timer)
      saving.current = window.api.saveEdit(apartment.id, job.photo, job.edit).then(onChange, report)
    }
    return saving.current
  }
  const flushRef = useRef(flush)
  flushRef.current = flush

  useEffect(() => {
    const onUnload = () => { flushRef.current() }
    window.addEventListener('beforeunload', onUnload)
    return () => { window.removeEventListener('beforeunload', onUnload); flushRef.current() }
  }, [])

  const remember = () => setHistory(h => ({ past: [...h.past.slice(-99), edit], future: [] }))

  const change = (patch: Partial<Edit>) => {
    if (!selected) return
    // Το σύρσιμο ενός slider μετράει ως μία αλλαγή, κάθε πινελιά ως ξεχωριστή.
    const key = Object.keys(patch).join()
    if (!pending.current || lastKey.current !== key || key === 'retouch') remember()
    lastKey.current = key
    commit(sanitize({ ...edit, ...patch }))
  }

  const travel = (from: 'past' | 'future', to: 'past' | 'future') => {
    const next = history[from].at(-1)
    if (busy || !selected || !next) return
    setHistory({ ...history, [from]: history[from].slice(0, -1), [to]: [...history[to], edit] })
    lastKey.current = ''
    commit(next)
  }
  const undo = () => travel('past', 'future')
  const redo = () => travel('future', 'past')

  const commit = (next: Edit) => {
    if (!selected) return
    setEdit(next)
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = { photo: selected, edit: next, timer: window.setTimeout(() => flushRef.current(), 400) }
  }

  const show = (photo: string | null) => {
    flush()
    setSelected(photo)
    setEdit(sanitize(photo ? apartment.edits?.[photo] : null))
    if (tool === 'crop') setTool('none')
    setRatio(0)
    setCompare(false)
    setHistory({ past: [], future: [] })
    onMessage('')
  }

  // Η φωτογραφία μπορεί να σβήστηκε από τον φάκελο όσο ήταν ανοιχτή.
  useEffect(() => {
    if (!selected || apartment.photos.includes(selected)) return
    if (pending.current) { clearTimeout(pending.current.timer); pending.current = null }
    show(null)
  }, [apartment.photos])

  const step = (delta: number) => {
    const n = apartment.photos.length
    if (selected) show(apartment.photos[(apartment.photos.indexOf(selected) + delta + n) % n])
  }

  // Η τρέχουσα φωτογραφία μένει πάντα ορατή στη λωρίδα.
  useEffect(() => {
    strip.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [selected, tab])

  // Με e.code, ώστε να δουλεύουν και με ελληνικό πληκτρολόγιο.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (withCommand(e) && selected && (e.code === 'KeyZ' || e.code === 'KeyY')) {
        e.preventDefault()
        if (e.code === 'KeyY' || e.shiftKey) redo()
        else undo()
      } else if (withCommand(e) && /^Digit[1-4]$/.test(e.code) && !busy) {
        e.preventDefault()
        openTab(TABS[Number(e.code.slice(5)) - 1][0])
      } else if (e.code === 'Backslash' && selected && !withCommand(e)) setCompare(true)
    }
    const onUp = (e: KeyboardEvent) => { if (e.code === 'Backslash') setCompare(false) }
    const onBlur = () => setCompare(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
    }
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || !selected || tab === 'order' || tab === 'save' || (e.target as HTMLElement).tagName === 'INPUT') return
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'Escape') tool !== 'none' ? setTool('none') : show(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const removePhoto = async (photo: string) => {
    onMessage('')
    try {
      await flush()
      const next = await window.api.removePhoto(apartment.id, photo)
      if (next) onChange(next)
    } catch (e) { report(e) }
  }

  const autoSettings = async () => {
    setBusy(true); onMessage('')
    try {
      await flush()
      const result = await window.api.auto(apartment.id, selected ? [selected] : apartment.photos)
      onChange(result.apartment)
      if (selected) { remember(); setEdit(sanitize(result.apartment.edits?.[selected])) }
      if (result.failed.length) onMessage(`Auto settings failed for: ${result.failed.join(', ')}`)
    } catch (e) { report(e) }
    setBusy(false)
  }

  const addPhotos = async (paths?: string[]) => {
    if (busy) return
    setBusy(true); onMessage('')
    try { await flush(); await onAddPhotos(paths) }
    catch (e) { report(e) }
    setBusy(false)
  }
  const drop = useFileDrop(addPhotos, report)

  const straighten = async () => {
    setBusy(true)
    try { change({ straighten: await window.api.autoStraighten(apartment.id, selected!, edit.lens) }) }
    catch (e) { report(e) }
    setBusy(false)
  }

  const openTab = (name: typeof tab) => {
    if (name === 'order' || name === 'save') show(null)
    setTab(name)
    setTool('none')
  }

  // Δείχνουμε αμέσως τη νέα σειρά και μετά την αποθηκεύουμε.
  const reorder = (photos: string[]) => {
    onChange({ ...apartment, photos })
    window.api.reorder(apartment.id, photos).then(onChange, report)
  }

  const setListing = (photo: string, excluded: boolean) => {
    onChange({ ...apartment, noListing: toggle(apartment.noListing, photo, excluded) })
    window.api.setListing(apartment.id, photo, excluded).then(onChange, report)
  }

  const ops = edit.retouch ?? []
  const setOps = (next: Op[]) => change({ retouch: next })
  const toolButton = (name: Tool, label: string, icon: 'brush' | 'polygon' | 'eraser') => (
    <button aria-pressed={tool === name} disabled={busy} onClick={() => setTool(tool === name ? 'none' : name)}><Icon name={icon} />{label}</button>
  )
  const brushSize = (
    <Slider label="Brush size (or scroll wheel)" min={0.5} max={8} step={0.5} value={brush} onChange={setBrush} />
  )

  // Η αναλογία ακολουθεί τον προσανατολισμό της φωτογραφίας (π.χ. 3:4 στις όρθιες).
  const oriented = (r: number) => (r && size.height > size.width ? 1 / r : r)

  const chooseRatio = (r: number) => {
    setRatio(r)
    if (r) change({ crop: centeredCrop(oriented(r), size.width, size.height) })
  }

  const slider = (label: string, key: 'brightness' | 'contrast' | 'highlights' | 'shadows' | 'straighten' | 'lens',
    min = -100, max = 100, stepSize = 1) => (
    <Slider label={label} min={min} max={max} step={stepSize} value={edit[key]} disabled={busy}
      text={key === 'straighten' ? `${edit[key].toFixed(1)}°` : undefined}
      onChange={v => change({ [key]: v })} onReset={() => change({ [key]: 0 })} />
  )

  const index = selected ? apartment.photos.indexOf(selected) : -1

  return (
    <div className="workspace" {...drop.handlers}>
      <TitleBar
        left={<>
          <button className="icon" aria-label="Home" title="Home" disabled={busy} onClick={onHome}><Icon name="back" /></button>
          <h1 title={`${apartment.address}, ${apartment.region}`}>{apartment.address}<small>{apartment.region}</small></h1>
        </>}
        center={(
          <nav className="tabs" aria-label="Editing stages">
            {TABS.map(([name, label], i) => (
              <button key={name} aria-pressed={tab === name} disabled={busy} title={shortcut(String(i + 1))}
                onClick={() => openTab(name)}>{label}</button>
            ))}
          </nav>
        )}
        right={<>
          <button className="icon" aria-label="Add photos" title="Add photos" disabled={busy}
            onClick={() => addPhotos()}><Icon name="addPhoto" /></button>
          <button className="icon" aria-label="Open folder" title="Open folder" onClick={onOpenFolder}><Icon name="folder" /></button>
          {!apartment.exported && <button className="icon danger" aria-label="Delete apartment" title="Delete apartment" disabled={busy}
                onClick={() => { flush().then(onRemove).catch(report) }}><Icon name="trash" /></button>}
        </>} />

      {!apartment.photos.length ? (
        <div className="blank">
          <Icon name="addPhoto" />
          <h2>No photos yet</h2>
          <p>Put them in the apartment’s folder and come back, or drag them here.</p>
          <div className="row">
            <button className="primary" disabled={busy} onClick={onOpenFolder}><Icon name="folder" />Open folder</button>
            <button disabled={busy} onClick={() => addPhotos()}><Icon name="addPhoto" />Add photos</button>
          </div>
        </div>
      ) : tab === 'save' ? <Review apartment={apartment} settings={settings} onSave={asIs => { flush().then(() => onSaveAndExit(asIs)) }} />
        : tab === 'order' ? <Numbering apartment={apartment} onReorder={reorder} onListing={setListing} /> : (
        <div className="editor">
          <section className="stage">
            {selected ? (
              <>
                <div className="bar">
                  <button onClick={() => show(null)} title="Esc"><Icon name="grid" />All</button>
                  <span className="name" title={selected}>{selected}</span>
                  <span className="spacer" />
                  <button className="icon" aria-label="Undo" title={`Undo (${shortcut('Z')})`} disabled={busy || !history.past.length} onClick={undo}><Icon name="undo" /></button>
                  <button className="icon" aria-label="Redo" title={`Redo (${isMac ? '⇧⌘Z' : 'Ctrl+Y'})`} disabled={busy || !history.future.length} onClick={redo}><Icon name="redo" /></button>
                  <button aria-pressed={compare} title="Hold this button or the \\ key to see the photo without light and blur changes"
                    onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)}>
                    <Icon name="compare" />Before
                  </button>
                  <span className="pager">
                    <button className="icon" aria-label="Previous" title="Previous (←)" disabled={busy} onClick={() => step(-1)}><Icon name="back" /></button>
                    <span>{index + 1} / {apartment.photos.length}</span>
                    <button className="icon" aria-label="Next" title="Next (→)" disabled={busy} onClick={() => step(1)}><Icon name="next" /></button>
                  </span>
                </div>
                <PhotoView key={selected} id={apartment.id} photo={selected} edit={edit} tool={tool} brush={brush / 100} compare={compare}
                  onBrushStep={steps => setBrush(b => Math.min(8, Math.max(0.5, b + steps * 0.5)))}
                  ratio={oriented(ratio)} onSize={setSize} onCrop={crop => change({ crop })} onOps={setOps} onError={report} />
                <div className="strip" ref={strip}>
                  {apartment.photos.map(p => (
                    <button key={p} className={p === selected ? 'current' : ''} aria-current={p === selected} disabled={busy} onClick={() => show(p)}>
                      <img src={thumb(apartment, p)} alt={p} loading="lazy" />
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="grid">
                {apartment.photos.map(p => (
                  <div key={p} className="tile">
                    <button className="sheet" disabled={busy} onClick={() => show(p)}>
                      <img src={thumb(apartment, p)} alt="" loading="lazy" />
                      <span className="caption"><small title={p}>{p}</small>
                        {apartment.edits?.[p] && <span className="edited" title="Edited"><Icon name="edited" /></span>}</span>
                    </button>
                    <button className="icon trash" disabled={busy} aria-label={`Delete: ${p}`} title="Delete photo"
                      onClick={() => removePhoto(p)}><Icon name="trash" /></button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <aside className="tools">
            {tab === 'blur' && (!selected ? <p className="hint">Open a photo to blur or remove something.</p> : (
              <>
                <section>
                  <h2>Blur</h2>
                  {toolButton('brush', 'Blur brush', 'brush')}
                  {tool === 'brush' && brushSize}
                  {toolButton('polygon', 'Blur with points', 'polygon')}
                  {tool === 'polygon' && <p className="hint">Click each corner, or hold the button and draw around the area. Close the shape at the first point or press Enter. Scroll to zoom, hold space to move the photo.</p>}
                  <Slider label="Blur strength" min={1} max={MAX_BLUR} value={edit.blur ?? DEFAULT_BLUR}
                    onChange={blur => change({ blur })} onReset={() => change({ blur: DEFAULT_BLUR })} />
                  <p className="hint">Applies to every blurred area in this photo.</p>
                </section>
                <section>
                  <h2>Remove</h2>
                  {toolButton('remove', 'Remove object', 'eraser')}
                  {tool === 'remove' && <>{brushSize}<p className="hint">Paint over a small object, such as a cable or socket.</p></>}
                </section>
                <section>
                  <button disabled={!ops.length} onClick={() => setOps(ops.slice(0, -1))}>Delete last area</button>
                  <button disabled={!ops.length} onClick={() => setOps([])}>Clear all</button>
                </section>
              </>
            ))}

            {tab === 'light' && <>
              <section>
                <button className="primary" disabled={busy} onClick={autoSettings}>
                  <Icon name="wand" />{busy ? 'Please wait…' : 'Auto settings'}
                </button>
                <p className="hint">{selected ? 'Only for this photo.' : 'For all photos. Open one for more tools.'}</p>
              </section>

              {selected && (
                <>
                  <section>
                    <h2>Light</h2>
                    {slider('Brightness', 'brightness')}
                    {slider('Contrast', 'contrast')}
                    {slider('Highlights', 'highlights')}
                    {slider('Shadows', 'shadows')}
                  </section>
                  <section>
                    <h2>Geometry</h2>
                    {slider('Straighten', 'straighten', -MAX_STRAIGHTEN, MAX_STRAIGHTEN, 0.1)}
                    <button disabled={busy} onClick={straighten}><Icon name="level" />Auto straighten</button>
                    {slider('Lens distortion', 'lens')}
                    <button disabled={busy} onClick={() => change({ lens: AUTO_LENS })}><Icon name="lens" />Auto Lens Correction</button>
                  </section>
                  <section>
                    <h2>Framing</h2>
                    <button aria-pressed={cropping} disabled={busy} onClick={() => setTool(cropping ? 'none' : 'crop')}>
                      <Icon name={cropping ? 'check' : 'crop'} />{cropping ? 'Finish crop' : 'Crop'}
                    </button>
                    {cropping && (
                      <>
                        <div className="segments">
                          {RATIOS.map(([label, r]) => (
                            <button key={label} aria-pressed={ratio === r} onClick={() => chooseRatio(r)}>{label}</button>
                          ))}
                        </div>
                        <button onClick={() => { setRatio(0); change({ crop: null }) }}>Remove crop</button>
                      </>
                    )}
                  </section>
                  <section>
                    <button className="quiet" disabled={busy} onClick={() => { setRatio(0); change(NEUTRAL) }}><Icon name="reset" />Reset</button>
                  </section>
                </>
              )}
            </>}
          </aside>
        </div>
      )}
      {drop.over && <div className="drop-hint"><Icon name="addPhoto" />Drop to add to this apartment</div>}
    </div>
  )
}
