import { useEffect, useRef, useState } from 'react'
import type { AddResult, Apartment, Api } from '../shared/types.ts'
import { NewApartment } from './NewApartment.tsx'
import { hasCode } from '../shared/codes.ts'
import { AddCode } from './AddCode.tsx'
import { Codes } from './Codes.tsx'
import { Copies } from './Copies.tsx'
import { LightCrop } from './LightCrop.tsx'
import { SettingsPage } from './SettingsPage.tsx'
import { Home, byPlace } from './Home.tsx'
import { Shortcuts } from './Shortcuts.tsx'
import { Rail, type View } from './Rail.tsx'
import { Setup } from './Setup.tsx'
import { Brand, Icon, Modal, TitleBar, shortcut, withCommand } from './ui.tsx'
import type { Settings } from '../shared/settings.ts'

declare global { interface Window { api: Api } }

// Το ?v αλλάζει με κάθε επεξεργασία, για να μη μένει η παλιά μικρογραφία στην cache.
export const thumb = (a: Apartment, photo: string) =>
  `thumb://${a.id}/${encodeURIComponent(photo)}?v=${encodeURIComponent(JSON.stringify(a.edits?.[photo] ?? ''))}`

export const errorText = (e: unknown) =>
  e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)

interface Notice { text: string; ok?: boolean; folder?: () => Promise<void>; next?: Apartment; code?: Apartment; undo?: () => void; stay?: boolean }
// folder: ανοίγει τον φάκελο με το αποτέλεσμα, next: το επόμενο διαμέρισμα σε εξέλιξη, code: τελειωμένο που περιμένει κωδικό

export function App() {
  const [items, setItems] = useState<Apartment[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState<string[] | null>(null) // οι φωτογραφίες που σύρθηκαν ήδη
  const [notice, setNotice] = useState<Notice | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [inSettings, setInSettings] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [job, setJob] = useState('') // τίτλος της δουλειάς που τρέχει
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>('all')
  const [area, setArea] = useState<string | null>(null)
  const [update, setUpdate] = useState<string | null>(null)
  const [copying, setCopying] = useState(false)
  const [counting, setCounting] = useState(false)
  const [coding, setCoding] = useState<Apartment | null>(null) // σε ποιο μπαίνει κωδικός
  const tried = useRef(new Set<string>()) // όσα δεν μεταφέρθηκαν ξαναδοκιμάζονται όταν γυρίζουμε στην εφαρμογή
  const [help, setHelp] = useState(false)
  useEffect(() => window.api.onProgress(text => setProgress(current => current === null ? null : text)), [])

  // Απλή επιβεβαίωση, χωρίς κουμπί: φεύγει μόνη της για να μην κρύβει τα εργαλεία.
  useEffect(() => {
    if (!notice?.ok || notice.undo || notice.folder || notice.stay) return
    const timer = setTimeout(() => setNotice(null), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  const setMessage = (text: string) => setNotice(text ? { text } : null)
  const fail = (e: unknown) => setMessage(errorText(e))

  // Όσο τρέχει μια μακριά δουλειά, η οθόνη κλειδώνει και δείχνει την πρόοδο.
  const working = async (title: string, job: () => Promise<void>) => {
    setJob(title); setProgress('Preparing…'); setNotice(null)
    try { await job() }
    catch (e) { fail(e) }
    await reload().catch(fail)
    setProgress(null)
  }

  const reload = async () => setItems(await window.api.list())
  useEffect(() => { reload().catch(fail) }, [])
  // Η άλλη συσκευή μπορεί να άλλαξε τους φακέλους: ξαναδιαβάζουμε όταν γυρίζουμε στην εφαρμογή.
  useEffect(() => {
    const onFocus = () => { tried.current.clear(); reload().catch(fail) }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])

  // Αρχείο που πέφτει έξω από ζώνη υποδοχής δεν πρέπει να ανοίξει στη θέση της εφαρμογής.
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files') || e.defaultPrevented) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'none'
    }
    window.addEventListener('dragover', stop)
    window.addEventListener('drop', stop)
    return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop) }
  }, [])

  // Στην εκκίνηση και κάθε λίγες ώρες, αθόρυβα: χωρίς internet η εφαρμογή δουλεύει κανονικά.
  useEffect(() => {
    const look = () => { window.api.checkUpdate().then(setUpdate, () => {}) }
    look()
    const timer = setInterval(look, 4 * 3600_000)
    return () => clearInterval(timer)
  }, [])
  const checkNow = () => {
    setNotice(null)
    window.api.checkUpdate().then(next => {
      setUpdate(next)
      if (!next) setNotice({ text: 'You have the latest version.', ok: true })
    }).catch(fail)
  }
  const installUpdate = () => working('Updating RoomLight', async () => {
    if (await window.api.installUpdate() === 'manual')
      setNotice({ text: 'The download opened in your browser. When it finishes, quit RoomLight, open the file and drag RoomLight to Applications, replacing the old one.', ok: true, stay: true })
    else await new Promise(() => {}) // μένει κλειδωμένη ώσπου να κλείσει μόνη της
  })

  const settingsAction = (action: Promise<Settings>) => {
    setNotice(null)
    action.then(next => { setSettings(next); return reload() }).catch(fail)
  }
  const openSettings = () => {
    setInSettings(true)
    settingsAction(window.api.settings())
  }
  // Αλλάζει πρώτα η οθόνη, ώστε τα sliders να κινούνται ομαλά, και μετά αποθηκεύεται.
  const changeSettings = (patch: Partial<Settings>) => {
    setSettings(current => current && { ...current, ...patch })
    window.api.saveSettings(patch).catch(fail)
  }
  useEffect(() => { settingsAction(window.api.settings()) }, [])
  const needsSetup = !!settings && (!settings.workDir || !settings.exportDir)

  const withPhoto = items.find(a => a.photos.length)

  const done = async (result: AddResult) => {
    await reload()
    setMessage(result.failed.length ? `Could not read: ${result.failed.join(', ')}` : '')
  }

  const open = items.find(a => a.id === openId)
  const home = !open && !inSettings && !needsSetup

  const goHome = () => {
    setOpenId(null); setInSettings(false); setNotice(null)
    reload().catch(fail)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'F1' && !creating && !copying && !counting && !coding && progress === null) { e.preventDefault(); setHelp(true) }
      if (help || !home || creating || copying || counting || coding || progress !== null || !withCommand(e)) return
      // Με e.code, ώστε να δουλεύουν και με ελληνικό πληκτρολόγιο.
      if (e.code === 'KeyN') { e.preventDefault(); setCreating([]) }
      else if (e.code === 'KeyF') { e.preventDefault(); document.getElementById('search')?.focus() }
      else if (e.code === 'Comma') { e.preventDefault(); openSettings() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Κωδικός που μπήκε με μετονομασία του φακέλου στον Explorer ή στον Finder: το τελειωμένο πάει στον DONE.
  useEffect(() => {
    if (!home || creating || copying || counting || coding || progress !== null) return
    const due = items.filter(a => a.waiting && hasCode(a.address) && !tried.current.has(a.id))
    if (!due.length) return
    due.forEach(a => tried.current.add(a.id))
    working('Moving to DONE', async () => {
      const { moved, failed } = await window.api.moveCoded()
      if (failed.length) setMessage(`Could not move to DONE: ${failed.join('; ')}`)
      else if (moved.length) setNotice({ text: `Moved to DONE: ${moved.join('; ')}`, ok: true, stay: true })
    })
  })

  // Ώσπου να διαβαστούν οι ρυθμίσεις, να μην αναβοσβήνει λάθος οθόνη.
  if (!settings && !notice) return <TitleBar left={null} />

  // Η περιοχή μπορεί να άδειασε στο μεταξύ.
  const shownArea = items.some(a => a.region === area) ? area : null
  const step = progress?.match(/(\d+) of (\d+)/)

  return (
    <div className={home ? 'shell' : 'shell plain'}>
      {home && <Rail items={items} view={view} area={shownArea} onView={setView} onArea={setArea}
        onNew={() => setCreating([])} onCopies={() => setCopying(true)} onCodes={() => setCounting(true)} onHelp={() => setHelp(true)} onSettings={openSettings}
        update={update} onUpdate={installUpdate} />}
      <div className="column">
      {!open && <TitleBar
        left={<>
          {inSettings && <button className="icon" aria-label="Home" title="Home" onClick={goHome}><Icon name="back" /></button>}
          {inSettings ? <h1>Settings</h1> : !home && <Brand />}
        </>}
        center={home && items.length > 0 && (
          <label className="search" title={shortcut('F')}>
            <Icon name="search" />
            <input id="search" type="search" placeholder="Street or area" aria-label="Search apartments" value={query}
              onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery('') }} />
          </label>
        )}
 />}

      {needsSetup && !inSettings ? (
        <Setup settings={settings}
          onPickWorkDir={() => settingsAction(window.api.pickWorkDir())}
          onPickExportDir={() => settingsAction(window.api.pickExportDir())} />
      ) : inSettings ? (
        settings && <SettingsPage settings={settings} sample={withPhoto ? thumb(withPhoto, withPhoto.photos[0]) : null}
          update={update} onCheckUpdate={checkNow} onUpdate={installUpdate}
          onChange={changeSettings}
          onPickWorkDir={() => settingsAction(window.api.pickWorkDir())}
          onPickExportDir={() => settingsAction(window.api.pickExportDir())}
          onPickLogo={() => settingsAction(window.api.pickLogo())}
          onRemoveLogo={() => settingsAction(window.api.removeLogo())} />
      ) : open ? (
        <LightCrop key={open.id} apartment={open} settings={settings} onMessage={setMessage} onHome={goHome} onHelp={() => setHelp(true)}
          onDone={(text, undo) => setNotice({ text, ok: true, undo })}
          onAddPhotos={async paths => {
            const result = await window.api.addPhotos(open.id, paths)
            if (result) await done(result)
          }}
          onRemove={async () => { if (await window.api.remove(open.id)) goHome() }}
          onOpenFolder={() => { window.api.openFolder(open.id).catch(fail) }}
          onAddCode={() => setCoding(open)}
          onSaveAndExit={asIs => working(asIs ? 'Moving to DONE' : 'Save & Export', async () => {
            const result = await (asIs ? window.api.moveReady(open.id) : window.api.saveAndExit(open.id))
            if (!result) return
            setOpenId(null)
            const waiting = items.filter(a => a.id !== open.id && !a.exported && !a.ready && !a.waiting && a.photos.length).sort(byPlace)
            const next = waiting.find(a => byPlace(a, open) > 0) ?? waiting[0]
            setNotice({ text: result.waiting ? `Done: ${open.address}, ${open.region}. It moves to DONE when you add its code.`
              : `${asIs ? 'Moved to DONE' : 'Save & Export finished'}: ${open.address}, ${open.region}`, ok: true, code: result.waiting ? open : undefined, folder: () => window.api.openFolder(open.id), next })
          })}
          onChange={next => setItems(all => all.map(a => a.id === next.id ? next : a))} />
      ) : (
        <Home items={items} query={query} view={view} area={shownArea} onError={fail}
          onOpen={id => { setOpenId(id); setNotice(null) }}
          onCreate={paths => setCreating(paths)}
          onAddCode={setCoding}
          onMoveReady={ids => working('Moving to DONE', async () => {
            const result = await window.api.moveAllReady(ids)
            if (!result) return
            const moved = `Moved to DONE: ${result.moved === 1 ? '1 apartment' : `${result.moved} apartments`}`
            setNotice(result.failed.length ? { text: `${moved}. Still in WIP: ${result.failed.join('; ')}` } : { text: moved, ok: true })
          })} />
      )}

      </div>

      {notice && (
        <div className={`toast${notice.ok ? ' ok' : ''}`} role={notice.ok ? 'status' : 'alert'}>
          {notice.ok && <Icon name="check" />}
          <p>{notice.text}</p>
          {notice.folder && <button onClick={() => { notice.folder!().catch(fail) }}>Open folder</button>}
          {notice.code && <button onClick={() => { setCoding(notice.code!); setNotice(null) }}>Add code</button>}
          {notice.next && <button className="primary" onClick={() => { setOpenId(notice.next!.id); setNotice(null) }}>Next: {notice.next.address}</button>}
          {notice.undo && <button onClick={() => { setNotice(null); notice.undo!() }}><Icon name="undo" />Undo</button>}
          <button className="icon" aria-label="Dismiss message" onClick={() => setNotice(null)}><Icon name="close" /></button>
        </div>
      )}

      {progress !== null && (
        <Modal label={job}>
          <div className="dialog progress" role="status">
            <h2>{job}</h2>
            <progress {...(step ? { value: Number(step[1]), max: Number(step[2]) } : {})} />
            <p>{progress}</p>
          </div>
        </Modal>
      )}

      {coding && <AddCode apartment={coding} onClose={() => setCoding(null)} onAdd={code => {
        const { id, region } = coding
        setCoding(null)
        working('Moving to DONE', async () => {
          const result = await window.api.addCode(id, code)
          if (!result) return
          setOpenId(null)
          setNotice({ text: `Moved to DONE with code ${code}: ${coding.address}, ${region}`, ok: true, folder: () => window.api.openFolder(id) })
        })
      }} />}

      {help && <Shortcuts onClose={() => setHelp(false)} />}

      {counting && <Codes onClose={() => setCounting(false)} onZip={name => {
        setCounting(false)
        working('Creating ZIP', async () => {
          const files = await window.api.makeZip()
          setNotice({ text: `${name} created with ${files === 1 ? '1 file' : `${files} files`}.`, ok: true, folder: window.api.showResult })
        })
      }} />}

      {copying && (
        <Copies onClose={() => setCopying(false)} onMake={(paths, total, percent) => {
          setCopying(false)
          working('Cropped copies', async () => {
            const made = await window.api.makeCopies(paths, total, percent)
            setNotice({ text: made === 1 ? '1 copy created.' : `${made} copies created.`, ok: true, folder: window.api.showResult })
          })
        }} />
      )}

      {creating && (
        <NewApartment regions={[...new Set(items.map(a => a.region))]} initial={creating}
          onClose={() => setCreating(null)}
          onCreated={() => { setQuery(''); return reload() }} />
      )}
    </div>
  )
}
