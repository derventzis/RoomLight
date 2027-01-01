import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, protocol, shell } from 'electron'
import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createStore } from './store.ts'
import { checkUpdate, installUpdate } from './updates.ts'
import { countAll } from './codes.ts'
import { inside } from './folders.ts'
import { folderName } from './exporter.ts'
import { hasCode, type CodeCount } from '../shared/codes.ts'

const PHOTO_TYPES = ['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff']
const isPhoto = (file: string) => PHOTO_TYPES.includes(path.extname(file).slice(1).toLowerCase())

protocol.registerSchemesAsPrivileged([{ scheme: 'thumb', privileges: { standard: true, secure: true } }])

// Η εφαρμογή λεγόταν «Fotografies Akiniton»: ο φάκελος ρυθμίσεων κρατάει το παλιό όνομα, για να μη χαθούν ρυθμίσεις και logo.
if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir'))
  app.setPath('userData', path.join(app.getPath('appData'), 'Fotografies Akiniton'))

app.whenReady().then(async () => {
  const store = createStore(path.join(app.getPath('userData'), 'data'), undefined, target => shell.trashItem(target))

  const serve = async (request: Request) => {
    const url = new URL(request.url)
    // Μεγάλη προεπισκόπηση του τελικού αποτελέσματος, για τον τελικό έλεγχο.
    if (url.searchParams.get('size') === 'large') {
      const jpeg = await store.large(url.hostname, decodeURIComponent(url.pathname.slice(1)))
      return new Response(new Uint8Array(jpeg), { headers: { 'content-type': 'image/jpeg' } })
    }
    const file = url.hostname === 'watermark-logo' ? store.logoPath
      : await store.thumbPath(url.hostname, decodeURIComponent(url.pathname.slice(1)))
    return net.fetch(pathToFileURL(file).toString())
  }
  // Ο φάκελος μπορεί να μετακινείται εκείνη τη στιγμή (export) ή η φωτογραφία να αντιγράφεται ακόμη: ξαναδοκιμάζουμε πριν βγει σπασμένη εικόνα.
  protocol.handle('thumb', async request => {
    for (const wait of [400, 1500, 4000]) {
      try { return await serve(request) }
      catch { await new Promise(resolve => setTimeout(resolve, wait)) }
    }
    return serve(request)
  })

  nativeTheme.themeSource = (await store.settings()).theme
  await store.migrate().catch(e => console.error(e))

  // Η μπάρα τίτλου είναι μέρος του UI. Τα κουμπιά του παραθύρου τα ζωγραφίζει το λειτουργικό:
  // δεξιά στα Windows, αριστερά στο macOS. Το CSS αφήνει χώρο με τα env(titlebar-area-*).
  const mac = process.platform === 'darwin'
  const overlay = () => ({
    height: 55, color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#eef2f7' : '#16243a'
  })
  const background = () => nativeTheme.shouldUseDarkColors ? '#10161f' : '#eef1f5'
  // Χωρίς χτισμένη εφαρμογή (npm start) το εικονίδιο δεν έρχεται από το exe ή το .app.
  const icon = path.join(__dirname, 'icon.png')
  if (mac && !app.isPackaged) app.dock?.setIcon(icon)
  if (!mac) app.setAppUserModelId('gr.photoprep.app')
  const win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 1020, minHeight: 640, title: 'RoomLight', icon,
    autoHideMenuBar: true, show: false, backgroundColor: background(),
    titleBarStyle: 'hidden', titleBarOverlay: mac ? { height: 56 } : overlay(),
    ...(mac && { trafficLightPosition: { x: 18, y: 21 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  })
  win.once('ready-to-show', () => win.show())
  nativeTheme.on('updated', () => {
    if (win.isDestroyed()) return
    win.setBackgroundColor(background())
    if (!mac) win.setTitleBarOverlay(overlay())
  })

  const pick = async (defaultPath?: string) => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose photos', defaultPath,
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Photos', extensions: PHOTO_TYPES }]
    })
    return r.canceled ? [] : r.filePaths
  }

  const bin = mac ? 'Trash' : 'Recycle Bin'
  // Το UI μπορεί να εισάγει μόνο αρχεία που διάλεξε ο ίδιος ο χρήστης.
  const picked = new Set<string>()
  ipcMain.handle('list', () => store.list())
  ipcMain.handle('pickPhotos', async (_e, inDone?: boolean) => {
    const paths = await pick(inDone ? (await store.settings()).exportDir ?? undefined : undefined)
    paths.forEach(p => picked.add(p))
    return paths
  })
  ipcMain.handle('create', (_e, region: string, address: string, paths: string[]) =>
    store.create(region, address, paths.filter(p => picked.has(p))))
  // Αρχεία ή φάκελοι που σύρθηκαν στο παράθυρο. Τη διαδρομή τη δίνει το preload από το ίδιο το αρχείο.
  ipcMain.handle('dropped', async (_e, dropped: string) => {
    if (!dropped) return []
    const files = (await fs.stat(dropped)).isDirectory()
      ? (await fs.readdir(dropped, { withFileTypes: true })).filter(f => f.isFile()).map(f => path.join(dropped, f.name))
        .sort((a, b) => a.localeCompare(b, 'el', { numeric: true }))
      : [dropped]
    const photos = files.filter(isPhoto)
    photos.forEach(p => picked.add(p))
    return photos
  })
  ipcMain.handle('openFolder', async (_e, id: string) => {
    const { exportDir, workDir } = await store.settings()
    const folder = await store.folderOf(id)
    // Η διαδρομή έρχεται από αρχείο που συγχρονίζεται: ανοίγουμε μόνο φακέλους μέσα στον WIP ή στον DONE.
    if (![exportDir, workDir].some(dir => dir && inside(folder, dir))) throw new Error('The folder was not found.')
    if (!(await fs.stat(folder).catch(() => null))?.isDirectory()) throw new Error(`The folder was not found: ${folder}`)
    const failure = await shell.openPath(folder)
    if (failure) throw new Error(failure)
  })
  ipcMain.handle('addPhotos', async (_e, id: string, dropped?: string[]) => {
    const paths = dropped ? dropped.filter(p => picked.has(p)) : await pick()
    return paths.length ? store.addPhotos(id, paths) : null
  })
  ipcMain.handle('remove', async (_e, id: string) => {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Cancel', 'Delete'], defaultId: 0, cancelId: 0,
      message: 'Delete this apartment?',
      detail: `This folder and everything in it moves to the ${bin}, and disappears from any other synced devices:\n${await store.folderOf(id)}`
    })
    if (response !== 1) return false
    await store.remove(id)
    return true
  })

  ipcMain.handle('removePhoto', async (_e, id: string, photo: string) => {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Cancel', 'Delete'], defaultId: 0, cancelId: 0,
      message: `Delete the photo “${photo}”?`,
      detail: `The file moves from the apartment’s folder to the ${bin}. Its edits are lost.`
    })
    return response === 1 ? store.removePhoto(id, photo) : null
  })
  ipcMain.handle('preview', (_e, id: string, photo: string, ops, detailed?: boolean) =>
    store.preview(id, photo, ops, detailed === true))
  ipcMain.handle('saveEdit', (_e, id: string, photo: string, edit) => store.saveEdit(id, photo, edit))
  ipcMain.handle('reorder', (_e, id: string, photos: string[]) => store.reorder(id, photos))
  ipcMain.handle('setListing', (_e, id: string, photo: string, excluded: boolean) =>
    store.setListing(id, photo, excluded))
  ipcMain.handle('auto', (_e, id: string, photos: string[]) => store.auto(id, photos))
  ipcMain.handle('autoStraighten', (_e, id: string, photo: string, lens: number) =>
    store.autoStraighten(id, photo, lens))

  // Να μη χαθεί αλλαγή που γράφεται ακόμη όταν κλείνει η εφαρμογή.
  let flushed = false
  app.on('will-quit', event => {
    if (flushed) return
    event.preventDefault()
    // Μικρή αναμονή για να φτάσει το τελευταίο μήνυμα του παραθύρου που έκλεισε.
    setTimeout(() => store.idle().then(() => { flushed = true; app.quit() }), 200)
  })

  ipcMain.handle('settings', () => store.settings())
  ipcMain.handle('saveSettings', async (_e, patch) => {
    // Ο φάκελος και το logo αλλάζουν μόνο από τα παράθυρα επιλογής.
    const next = await store.saveSettings({
      ...(patch.theme && { theme: patch.theme }), ...(patch.watermark && { watermark: patch.watermark })
    })
    nativeTheme.themeSource = next.theme
    return next
  })
  // Οι δύο φάκελοι πρέπει να είναι ξεχωριστοί, αλλιώς μπερδεύονται τα WIP με τα τελικά.
  const pickDir = async (key: 'workDir' | 'exportDir', title: string) => {
    const current = await store.settings()
    const r = await dialog.showOpenDialog(win, { title, properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled) return current
    const chosen = r.filePaths[0]
    const other = key === 'workDir' ? current.exportDir : current.workDir
    if (other && (inside(chosen, other) || inside(other, chosen)))
      throw new Error('The WIP and DONE folders must be separate.')
    const next = await store.saveSettings({ [key]: chosen })
    await store.migrate()
    return next
  }
  ipcMain.handle('pickWorkDir', () => pickDir('workDir', 'WIP folder (apartments in progress)'))
  ipcMain.handle('pickExportDir', () => pickDir('exportDir', 'DONE folder (finished folders)'))
  ipcMain.handle('pickLogo', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose logo', properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'svg', 'webp', 'jpg', 'jpeg'] }]
    })
    return r.canceled ? store.settings() : store.setLogo(r.filePaths[0])
  })
  ipcMain.handle('removeLogo', () => store.removeLogo())

  const progress = (text: string) => { if (!win.isDestroyed()) win.webContents.send('progress', text) }

  let result = '' // ό,τι φτιάχτηκε τελευταίο, για το «Open folder»
  ipcMain.handle('makeCopies', async (_e, paths: string[], total: number, percent: number) => {
    const copies = await store.makeCopies(paths.filter(p => picked.has(p)), total, percent, progress)
    result = copies[0]
    return copies.length
  })
  ipcMain.handle('showResult', () => { if (result) shell.showItemInFolder(result) })

  // Το UI δίνει μόνο το όνομα: φάκελοι και θέση έρχονται από τα παράθυρα που απάντησε ο χρήστης.
  let counted: CodeCount | null = null, zipTarget = '', zipDir = app.getPath('downloads')
  ipcMain.handle('pickZip', async (_e, name: string) => {
    const r = await dialog.showSaveDialog(win, {
      title: 'Save ZIP', defaultPath: path.join(zipDir, `${folderName(name.replace(/\.zip$/i, ''))}.zip`),
      filters: [{ name: 'ZIP file', extensions: ['zip'] }]
    })
    if (r.canceled || !r.filePath) return null
    zipTarget = /\.zip$/i.test(r.filePath) ? r.filePath : `${r.filePath}.zip`
    zipDir = path.dirname(zipTarget)
    return path.basename(zipTarget)
  })
  ipcMain.handle('makeZip', async () => {
    if (!counted?.folders.length || !zipTarget) throw new Error('Count the codes of a folder first.')
    const files = await store.makeZip(counted.root, counted.folders.map(f => f.path), zipTarget, progress)
    result = zipTarget
    return files
  })
  ipcMain.handle('countCodes', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Folder to count', properties: ['openDirectory'], defaultPath: (await store.settings()).exportDir ?? undefined
    })
    return r.canceled ? null : counted = await countAll(r.filePaths[0])
  })

  ipcMain.handle('version', () => app.getVersion())
  ipcMain.handle('checkUpdate', () => checkUpdate())
  // Πριν κλείσει για την εγκατάσταση, τελειώνει ό,τι γράφεται ακόμη στον δίσκο.
  ipcMain.handle('installUpdate', () => installUpdate(progress, async () => { await store.idle(); flushed = true }))

  // false όταν δεν υπάρχει φάκελος DONE και ο χρήστης δεν διάλεξε.
  const haveDone = async () => {
    const { exportDir } = await store.settings()
    if (exportDir && existsSync(exportDir)) return true
    const next = await pickDir('exportDir', 'DONE folder (finished folders)')
    return !!next.exportDir && existsSync(next.exportDir)
  }
  ipcMain.handle('moveReady', async (_e, id: string) => await haveDone() ? store.moveReady(id) : null)

  ipcMain.handle('moveAllReady', async (_e, ids: string[]) => {
    if (!await haveDone()) return null
    const names = new Map((await store.list()).filter(a => a.ready && ids.includes(a.id)).map(a => [a.id, `${a.address}, ${a.region}`]))
    if (!names.size) return { moved: 0, failed: [] }
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Cancel', 'Move'], defaultId: 1, cancelId: 0,
      message: names.size === 1 ? 'Move 1 ready apartment to DONE?' : `Move ${names.size} ready apartments to DONE?`,
      detail: `Their folders leave WIP and go to DONE exactly as they are:\n\n${[...names.values()].join('\n')}`
    })
    if (response !== 1) return null
    // Ένα που αποτυγχάνει μένει στο WIP και δεν σταματάει τα υπόλοιπα.
    const failed: string[] = []
    let at = 0
    for (const [id, name] of names) {
      progress(`Apartment ${++at} of ${names.size}: ${name}`)
      try { await store.moveReady(id) }
      catch (e) { console.error(e); failed.push(name) }
    }
    return { moved: names.size - failed.length, failed }
  })

  ipcMain.handle('addCode', async (_e, id: string, code: string) => await haveDone() ? store.moveCoded(id, String(code)) : null)

  ipcMain.handle('moveCoded', async () => {
    const moved: string[] = [], failed: string[] = []
    const due = (await store.list()).filter(a => a.waiting && hasCode(a.address))
    for (const [i, a] of due.entries()) {
      const name = `${a.address}, ${a.region}`
      progress(`Apartment ${i + 1} of ${due.length}: ${name}`)
      try { await store.moveCoded(a.id); moved.push(name) }
      catch (e) { console.error(e); failed.push(name) }
    }
    return { moved, failed }
  })

  ipcMain.handle('saveAndExit', async (_e, id: string) => {
    if (!await haveDone()) return null
    const { logo } = await store.settings()
    if (!logo) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Cancel', 'Continue without watermark'], defaultId: 0, cancelId: 0,
        message: 'No logo has been uploaded.',
        detail: 'Without a logo, the WATERMARK folders will not be created. You can upload one in Settings.'
      })
      if (response !== 1) return null
    }
    if (await store.hasOutput(id)) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning', buttons: ['Cancel', 'Create new ones'], defaultId: 0, cancelId: 0,
        message: 'This apartment already has finished photos.',
        detail: `Save & Export creates new INTERNET and WATERMARK photos from the originals. The ones already in the WIP folder move to the ${bin}.`
      })
      if (response !== 1) return null
    }
    return store.saveAndExit(id, progress)
  })

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))
})

app.on('window-all-closed', () => app.quit())
