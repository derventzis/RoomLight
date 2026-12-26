import { useEffect, useState } from 'react'
import type { AddResult, Apartment, Api } from '../shared/types.ts'
import { NewApartment } from './NewApartment.tsx'
import { LightCrop } from './LightCrop.tsx'
import { SettingsPage } from './SettingsPage.tsx'
import { Home } from './Home.tsx'
import { Setup } from './Setup.tsx'
import { Brand, Icon, Modal, TitleBar, shortcut, withCommand } from './ui.tsx'
import type { Settings } from '../shared/settings.ts'

declare global { interface Window { api: Api } }

// Το ?v αλλάζει με κάθε επεξεργασία, για να μη μένει η παλιά μικρογραφία στην cache.
export const thumb = (a: Apartment, photo: string) =>
  `thumb://${a.id}/${encodeURIComponent(photo)}?v=${encodeURIComponent(JSON.stringify(a.edits?.[photo] ?? ''))}`

export const errorText = (e: unknown) =>
  e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)

interface Notice { text: string; ok?: boolean; exportedId?: string } // exportedId: ανοίγει τον τελικό φάκελο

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
  useEffect(() => window.api.onProgress(text => setProgress(current => current === null ? null : text)), [])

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
    const onFocus = () => { reload().catch(fail) }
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
      if (!home || creating || progress !== null || !withCommand(e)) return
      // Με e.code, ώστε να δουλεύουν και με ελληνικό πληκτρολόγιο.
      if (e.code === 'KeyN') { e.preventDefault(); setCreating([]) }
      else if (e.code === 'KeyF') { e.preventDefault(); document.getElementById('search')?.focus() }
      else if (e.code === 'Comma') { e.preventDefault(); openSettings() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Ώσπου να διαβαστούν οι ρυθμίσεις, να μην αναβοσβήνει λάθος οθόνη.
  if (!settings && !notice) return <TitleBar left={null} />

  const step = progress?.match(/(\d+) of (\d+)/)

  return (
    <>
      {!open && <TitleBar
        left={<>
          {inSettings && <button className="icon" aria-label="Home" title="Home" onClick={goHome}><Icon name="back" /></button>}
          {inSettings ? <h1>Settings</h1> : <Brand />}
        </>}
        center={home && items.length > 0 && (
          <label className="search" title={shortcut('F')}>
            <Icon name="search" />
            <input id="search" type="search" placeholder="Street or area" aria-label="Search apartments" value={query}
              onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery('') }} />
          </label>
        )}
        right={home && <>
          <button className="icon" aria-label="Settings" title={`Settings (${shortcut(',')})`} onClick={openSettings}><Icon name="settings" /></button>
          <button className="primary" title={shortcut('N')} onClick={() => setCreating([])}><Icon name="plus" />New apartment</button>
        </>} />}

      {needsSetup && !inSettings ? (
        <Setup settings={settings}
          onPickWorkDir={() => settingsAction(window.api.pickWorkDir())}
          onPickExportDir={() => settingsAction(window.api.pickExportDir())} />
      ) : inSettings ? (
        settings && <SettingsPage settings={settings} sample={withPhoto ? thumb(withPhoto, withPhoto.photos[0]) : null}
          onChange={changeSettings}
          onPickWorkDir={() => settingsAction(window.api.pickWorkDir())}
          onPickExportDir={() => settingsAction(window.api.pickExportDir())}
          onPickLogo={() => settingsAction(window.api.pickLogo())}
          onRemoveLogo={() => settingsAction(window.api.removeLogo())} />
      ) : open ? (
        <LightCrop key={open.id} apartment={open} settings={settings} onMessage={setMessage} onHome={goHome}
          onAddPhotos={async paths => {
            const result = await window.api.addPhotos(open.id, paths)
            if (result) await done(result)
          }}
          onRemove={async () => { if (await window.api.remove(open.id)) goHome() }}
          onOpenFolder={() => { window.api.openFolder(open.id).catch(fail) }}
          onSaveAndExit={asIs => working(asIs ? 'Moving to DONE' : 'Save & Export', async () => {
            const result = await (asIs ? window.api.moveReady(open.id) : window.api.saveAndExit(open.id))
            if (!result) return
            setOpenId(null)
            setNotice({ text: `${asIs ? 'Moved to DONE' : 'Save & Export finished'}: ${open.address}, ${open.region}`, ok: true, exportedId: open.id })
          })}
          onChange={next => setItems(all => all.map(a => a.id === next.id ? next : a))} />
      ) : (
        <Home items={items} query={query} onError={fail}
          onOpen={id => { setOpenId(id); setNotice(null) }}
          onCreate={paths => setCreating(paths)}
          onMoveReady={ids => working('Moving to DONE', async () => {
            const result = await window.api.moveAllReady(ids)
            if (!result) return
            const moved = `Moved to DONE: ${result.moved === 1 ? '1 apartment' : `${result.moved} apartments`}`
            setNotice(result.failed.length ? { text: `${moved}. Still in WIP: ${result.failed.join('; ')}` } : { text: moved, ok: true })
          })} />
      )}

      {notice && (
        <div className={`toast${notice.ok ? ' ok' : ''}`} role={notice.ok ? 'status' : 'alert'}>
          {notice.ok && <Icon name="check" />}
          <p>{notice.text}</p>
          {notice.exportedId && <button onClick={() => { window.api.openFolder(notice.exportedId!).catch(fail) }}>Open folder</button>}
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

      {creating && (
        <NewApartment regions={[...new Set(items.map(a => a.region))]} initial={creating}
          onClose={() => setCreating(null)}
          onCreated={() => { setQuery(''); return reload() }} />
      )}
    </>
  )
}
