import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import type { AddResult, Apartment, AutoResult, ExportResult } from '../shared/types.ts'
import { isNeutral, render, sanitize, NEUTRAL, type Edit, type Pixels } from '../shared/edit.ts'
import { autoStraighten, autoTone } from '../shared/analyze.ts'
import { applyBlur, sanitizeOps, type Op } from '../shared/retouch.ts'
import { loadPixels, fromPixels, sourcePixels } from './images.ts'
import { buildOutput, contentKey, renderPhoto } from './exporter.ts'
import { makeCopies } from './copies.ts'
import { makeZip } from './zip.ts'
import { adoptLocal, doneFolder, exists, indexFile, patchesOf, publish, rawOf, readApartment, readJson, remove as removeDir,
  rename, reopen, discard, isOurs, placeOutput, collectOutput, scanDone, scanWip, thumbOf, wipFolder, legacyFolder, readWip, wipEntry, hasOutput, carryExtras, moveToDone, writeApartment, writeIndex, type Entry } from './folders.ts'
import { sanitizeSettings, type Settings } from '../shared/settings.ts'
import { cleanCode, hasCode, withCode } from '../shared/codes.ts'
import { isReorder, toggle } from '../shared/order.ts'
import { canonicalRegion } from '../shared/match.ts'

// Η cache του libvips κρατάει ανοιχτά αρχεία, και στα Windows δεν σβήνονται μετά (κολλούσε το Save & Export με webp).
sharp.cache(false)

async function writeThumb(source: string, target: string, patches: string, edit: Edit) {
  let image = sharp(source).rotate()
  if (!isNeutral(edit)) {
    const ops = edit.retouch ?? []
    const out = render(applyBlur(await sourcePixels(source, patches, ops, 1200), ops, edit.blur), edit)
    image = sharp(Buffer.from(out.data.buffer), { raw: { width: out.width, height: out.height, channels: 4 } })
  }
  await image.resize(480, 360, { fit: 'cover' }).jpeg({ quality: 82 }).toFile(target)
}

// `trash`: στην εφαρμογή ο Κάδος του συστήματος. Στον φάκελο WIP υπάρχουν και αρχεία του χρήστη.
export function createStore(root: string, now = () => Date.now(), trash: (target: string) => Promise<void> = removeDir) {
  const cacheDir = path.join(root, 'cache')
  const seenFile = path.join(root, 'seen.json')
  // Όλες οι αλλαγές γίνονται μία-μία, για να μη χαθούν εγγραφές.
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job, job)
    queue = next
    return next
  }

  // Ο φάκελος WIP πρέπει να υπάρχει: αν λείπει (π.χ. δεν άνοιξε το Drive) δεν τον ξαναφτιάχνουμε σιωπηλά.
  async function workDir(): Promise<string> {
    const { workDir } = await settings()
    if (!workDir) throw new Error('Choose the WIP folder in Settings first.')
    if (!await exists(workDir)) throw new Error(`The WIP folder was not found: ${workDir}`)
    return workDir
  }

  const known = new Map<string, Entry>() // για να μη σαρώνονται οι φάκελοι σε κάθε μικρογραφία

  // Όσα υπάρχουν στο WIP υπερισχύουν: ένα exported που ξανάνοιξε εμφανίζεται μία φορά.
  async function scan(): Promise<Entry[]> {
    const config = await settings()
    // Αν λείπει ο φάκελος DONE (π.χ. δεν άνοιξε το Drive), δεν δείχνουμε και δεν σβήνουμε τίποτα.
    const done = config.exportDir && await exists(config.exportDir)
      ? await scanDone(config.exportDir, cacheDir, seenFile, now()) : []
    const wip = config.workDir ? await scanWip(await workDir()) : []
    known.clear()
    for (const entry of [...done, ...wip]) {
      const other = known.get(entry.apartment.id)
      // Διπλό αντίγραφο από το sync: κρατάμε το πιο πρόσφατο.
      if (other && other.exported === entry.exported && (other.apartment.updatedAt ?? '') > (entry.apartment.updatedAt ?? '')) continue
      // Υπόλοιπο στο WIP χωρίς φωτογραφίες (π.χ. βίντεο, όταν δεν υπάρχει Κάδος) δεν κρύβει το τελειωμένο.
      if (other?.exported && !entry.apartment.photos.length) continue
      known.set(entry.apartment.id, entry)
    }
    return [...known.values()].sort((a, b) => a.apartment.createdAt.localeCompare(b.apartment.createdAt))
  }

  const list = async (): Promise<Apartment[]> => (await scan()).map(e => e.apartment)

  const raw = async (entry: Entry, photo: string) => rawOf(entry, photo, (await settings()).exportDir)

  async function find(id: string, photo?: string): Promise<Entry> {
    let entry = known.get(id)
    // Ξαναδιαβάζουμε το αρχείο: μπορεί να το άλλαξε η άλλη συσκευή.
    const { exportDir } = await settings()
    const fresh = entry && (entry.found
      ? exportDir && await exists(doneFolder(exportDir, entry.apartment)) ? entry.apartment : null
      : entry.exported
      ? exportDir && await readJson(indexFile(exportDir, id))
      : entry.photosDir ? (await readWip(entry.photosDir))?.apartment
      : await readApartment(entry.dir))
    if (entry && fresh && fresh.id === id)
      entry.apartment = { ...fresh, exported: entry.exported ? entry.apartment.exported : undefined }
    else {
      await scan()
      entry = known.get(id)
    }
    if (!entry) throw new Error('The apartment was not found.')
    if (photo !== undefined && !entry.apartment.photos.includes(photo)) throw new Error('The photo was not found.')
    return entry
  }

  // Κάθε αλλαγή γράφεται στο WIP. Ένα exported διαμέρισμα ξανανοίγει με την πρώτη αλλαγή.
  async function editable(entry: Entry): Promise<Entry> {
    if (!entry.exported) return entry
    const { exportDir } = await settings()
    const work = await workDir()
    // Από εδώ και πέρα έχει στοιχεία, ώστε το νέο Save & Export να αντικαταστήσει τον ίδιο φάκελο.
    if (entry.found) await writeIndex(exportDir!, entry.apartment)
    const next = await reopen(entry, exportDir!, work) // οι μικρογραφίες φτιάχνονται όταν ζητηθούν
    known.set(next.apartment.id, next)
    return next
  }

  // Οι μικρογραφίες δεν συγχρονίζονται: φτιάχνονται εδώ όταν ζητηθούν (εκτός από την παλιά διάταξη του WIP).
  async function thumbPath(id: string, photo: string): Promise<string> {
    const entry = await find(id, photo)
    if (!entry.exported && !entry.photosDir) return thumbOf(entry, photo)
    return cachedThumb(entry, photo, sanitize(entry.apartment.edits?.[photo]))
  }

  const cacheOf = (entry: Entry) => path.join(cacheDir, path.basename(entry.apartment.id), 'thumbs')

  async function cachedThumb(entry: Entry, photo: string, edit: Edit): Promise<string> {
    const source = await raw(entry, photo)
    const { size, mtimeMs } = await fs.stat(source)
    const key = createHash('sha1').update(JSON.stringify([edit, size, Math.round(mtimeMs / 1000)])).digest('hex').slice(0, 12)
    const file = path.join(cacheOf(entry), `${path.basename(photo)}.${key}.jpg`)
    if (!await exists(file)) {
      await fs.mkdir(path.dirname(file), { recursive: true })
      const tmp = `${file}.${randomUUID()}.tmp`
      await writeThumb(source, tmp, patchesOf(entry, photo), edit)
      await rename(tmp, file)
    }
    return file
  }

  async function write(entry: Entry, apartment: Apartment): Promise<Apartment> {
    entry.apartment = { ...apartment, ready: undefined, waiting: undefined, updatedAt: new Date().toISOString() }
    await writeApartment(entry.dir, entry.apartment)
    return entry.apartment
  }

  // Αντιγράφει τα πρωτότυπα (τα αρχικά αρχεία δεν πειράζονται ποτέ) και φτιάχνει μικρογραφίες.
  async function importPhotos(entry: Entry, sources: string[]): Promise<AddResult> {
    const { apartment } = entry
    const target = entry.photosDir ?? path.join(entry.dir, 'raw')
    await fs.mkdir(target, { recursive: true })
    const taken = new Set([...apartment.photos, ...await fs.readdir(target)].map(p => p.toLowerCase()))
    const failed: string[] = []
    const photos = [...apartment.photos]
    for (const source of sources) {
      const { name: stem, ext } = path.parse(source)
      let name = stem + ext
      for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${stem} (${i})${ext}`
      const copy = path.join(target, name)
      try {
        // Με προσωρινό όνομα, ώστε να μην εμφανιστεί μισή φωτογραφία αν διαβαστεί ο φάκελος στο μεταξύ.
        const part = path.join(target, `.${name}.part`)
        await fs.copyFile(source, part)
        await rename(part, copy)
        if (entry.photosDir) await cachedThumb(entry, name, NEUTRAL)
        else await writeThumb(copy, thumbOf(entry, name), '', NEUTRAL)
        taken.add(name.toLowerCase())
        photos.push(name)
      } catch {
        await removeDir(copy)
        await removeDir(path.join(target, `.${name}.part`))
        failed.push(path.basename(source))
      }
    }
    return { apartment: { ...apartment, photos }, failed }
  }

  async function putEdit(entry: Entry, apartment: Apartment, photo: string, edit: Edit): Promise<Apartment> {
    if (entry.photosDir) {
      const file = await cachedThumb(entry, photo, edit)
      // Οι μικρογραφίες των προηγούμενων ρυθμίσεων δεν ξαναχρειάζονται.
      const old = (await fs.readdir(cacheOf(entry))).filter(n => n.startsWith(path.basename(photo) + '.') && n !== path.basename(file))
      await Promise.all(old.filter(n => /\.[0-9a-f]{12}\.jpg$/.test(n)).map(n => removeDir(path.join(cacheOf(entry), n)).catch(() => {})))
    } else await writeThumb(await raw(entry, photo), thumbOf(entry, photo), patchesOf(entry, photo), edit)
    const edits = { ...apartment.edits }
    if (isNeutral(edit)) delete edits[photo]
    else edits[photo] = edit
    return { ...apartment, edits }
  }

  const straightenOf = async (file: string, lens: number) =>
    autoStraighten(render(await loadPixels(file, 900), sanitize({ lens })))

  // Διαμερίσματα από την προηγούμενη έκδοση (μέσα στην εφαρμογή) αντιγράφονται στο WIP.
  // Τα παλιά αρχεία δεν σβήνονται.
  async function migrateOld() {
    const { exportDir } = await settings()
    if (exportDir && await exists(exportDir)) await adoptLocal(path.join(root, 'exported'), exportDir, cacheDir)
    const db = path.join(root, 'apartments.json')
    if (!await exists(db)) return
    const config = await settings()
    if (!config.workDir || !await exists(config.workDir)) return
    for (const old of JSON.parse(await fs.readFile(db, 'utf8'))) {
      const { saved, exported, ...apartment } = old
      const dir = legacyFolder(config.workDir, apartment)
      for (const name of ['raw', 'thumbs', 'patches']) {
        const from = path.join(root, 'apartments', apartment.id, name)
        if (await exists(from)) await fs.cp(from, path.join(dir, name), { recursive: true })
      }
      await writeApartment(dir, apartment)
    }
    await rename(db, db + '.migrated')
  }

  // Τοποθετεί τον έτοιμο φάκελο στον DONE και βγάζει το διαμέρισμα από το WIP.
  async function deliver(
    entry: Entry, built: string, rawFiles: string[], exportDir: string, previous: Apartment | null
  ): Promise<ExportResult> {
    const { id } = entry.apartment
    const result = await publish(built, rawFiles, exportDir, entry.apartment, previous)
    const record: Apartment = { ...entry.apartment, ...result, ready: undefined, waiting: undefined, finished: undefined,
      exported: new Date().toISOString() }
    // Πρώτα γράφονται τα στοιχεία στον DONE και μετά σβήνεται το WIP.
    await writeIndex(exportDir, record)
    const patches = path.join(entry.dir, 'patches')
    const target = doneFolder(exportDir, record)
    if (!entry.exported) {
      if (entry.photosDir) await carryExtras(entry, target)
      if (await exists(patches))
        await fs.cp(patches, path.join(cacheDir, path.basename(id), 'patches'), { recursive: true })
      if (!entry.photosDir) await discard(entry.dir)
      else {
        const folder = entry.photosDir
        await trash(folder).catch(async e => {
          // Χωρίς Κάδο (π.χ. δίσκος δικτύου) φεύγουν μόνο όσα βρίσκονται πια στον DONE.
          console.error(e)
          for (const photo of entry.apartment.photos) await removeDir(rawOf(entry, photo, exportDir))
          if (entry.apartment.waiting) for (const name of ['INTERNET', 'WATERMARK']) await removeDir(path.join(folder, name))
          await removeDir(entry.dir)
          await fs.rmdir(folder).catch(() => {}) // μόνο αν άδειασε
        })
        await fs.rmdir(path.dirname(folder)).catch(() => {}) // μόνο αν άδειασε η περιοχή
      }
    }
    known.delete(id)
    return { path: target }
  }

  const settingsFile = path.join(root, 'settings.json')
  const logoPath = path.join(root, 'logo.png')

  async function settings(): Promise<Settings> {
    try {
      return sanitizeSettings(JSON.parse(await fs.readFile(settingsFile, 'utf8')))
    } catch (e) {
      // Χαλασμένο αρχείο ρυθμίσεων δεν πρέπει να εμποδίζει το άνοιγμα της εφαρμογής.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error(e)
      return sanitizeSettings(null)
    }
  }

  const updateSettings = (change: (current: Settings) => Settings | Promise<Settings>) => serial(async () => {
    const next = sanitizeSettings(await change(await settings()))
    await fs.mkdir(root, { recursive: true })
    await fs.writeFile(settingsFile + '.tmp', JSON.stringify(next, null, 2))
    await fs.rename(settingsFile + '.tmp', settingsFile)
    return next
  })

  return {
    list,
    settings,
    migrate: () => serial(migrateOld),

    large: (id: string, photo: string) => serial(async () => {
      const entry = await find(id, photo)
      const edit = sanitize(entry.apartment.edits?.[photo])
      return renderPhoto(await raw(entry, photo), patchesOf(entry, photo), edit, 1600, true)
    }),

    // «Save & Export»: φτιάχνει τις τελικές φωτογραφίες. Χωρίς κωδικό στο όνομα μένουν στον φάκελο του WIP και το
    // διαμέρισμα περιμένει. Με κωδικό, ή όταν διορθώνεται κάτι που είναι ήδη στον DONE, πάει κατευθείαν εκεί.
    saveAndExit: (id: string, progress: (text: string) => void): Promise<ExportResult> => serial(async () => {
      const config = await settings()
      if (!config.exportDir || !await exists(config.exportDir)) throw new Error('The DONE folder was not found.')
      let entry = await find(id)
      if (!entry.apartment.photos.length) throw new Error('This apartment has no photos yet.')
      const previous = await readJson(indexFile(config.exportDir, id))
      const direct = entry.exported || hasCode(entry.apartment.address) || !!previous && await isOurs(config.exportDir, previous)
      // Στήνεται πρώτα τοπικά, ώστε να μη συγχρονίζονται μισά αρχεία.
      const built = path.join(root, 'build', path.basename(id))
      try {
        const rawFiles = await buildOutput(entry.apartment, {
          outDir: built,
          raw: photo => rawOf(entry, photo, config.exportDir),
          patches: photo => patchesOf(entry, photo),
          watermark: config.logo ? { file: logoPath, logo: config.logo, settings: config.watermark } : null
        }, (done, total) => progress(`Photo ${done} of ${total}`))
        if (direct) {
          progress('Moving to the DONE folder…')
          return await deliver(entry, built, rawFiles, config.exportDir, previous)
        }
        progress('Saving the finished photos…')
        if (!entry.photosDir) {
          // Η παλιά διάταξη δεν έχει θέση για τις τελικές: περνάει πρώτα στη νέα.
          const old = entry.dir
          entry = await reopen(entry, config.exportDir, await workDir())
          known.set(id, entry)
          await discard(old)
        }
        await placeOutput(built, entry, trash)
        await write(entry, { ...entry.apartment, finished: { at: new Date().toISOString(), key: contentKey(entry.apartment) } })
        return { path: entry.photosDir!, waiting: true }
      } finally {
        await removeDir(built)
      }
    }),

    // Ένα τελειωμένο πάει στον DONE όταν έχει κωδικό: από την εφαρμογή (`code`) ή από τη μετονομασία του φακέλου του.
    moveCoded: (id: string, code?: string): Promise<ExportResult> => serial(async () => {
      const { exportDir } = await settings()
      if (!exportDir || !await exists(exportDir)) throw new Error('The DONE folder was not found.')
      const entry = await find(id)
      if (entry.exported || !entry.photosDir || !entry.apartment.waiting)
        throw new Error('The photos have changed since they were finished. Use Save & Export again.')
      const clean = code === undefined ? null : cleanCode(code)
      if (code !== undefined && !clean) throw new Error('Enter a property code with at least 3 digits, like 1234 or 1234-1235.')
      const address = clean ? withCode(entry.apartment.address, clean) : entry.apartment.address
      if (!hasCode(address)) throw new Error('This apartment has no property code yet.')
      const built = path.join(root, 'build', path.basename(id))
      try {
        const rawFiles = await collectOutput(entry, built)
        return await deliver({ ...entry, apartment: { ...entry.apartment, address } }, built, rawFiles, exportDir,
          await readJson(indexFile(exportDir, id)))
      } finally {
        await removeDir(built)
      }
    }),

    moveReady: (id: string): Promise<ExportResult> => serial(async () => {
      const { exportDir } = await settings()
      if (!exportDir || !await exists(exportDir)) throw new Error('The DONE folder was not found.')
      const entry = await find(id)
      if (entry.exported || !entry.photosDir || !entry.apartment.ready)
        throw new Error('The finished photos have changed. Use Save & Export instead.')
      const record = await moveToDone(entry, exportDir, trash)
      known.delete(id)
      return { path: doneFolder(exportDir, record) }
    }),

    // Στη σειρά με τα υπόλοιπα, ώστε να μη μετακινηθεί ο φάκελος ούτε να κλείσει η εφαρμογή στη μέση.
    makeCopies: (...args: Parameters<typeof makeCopies>) => serial(() => makeCopies(...args)),
    makeZip: (...args: Parameters<typeof makeZip>) => serial(() => makeZip(...args)),

    logoPath,
    saveSettings: (patch: Partial<Settings>) => updateSettings(current => ({ ...current, ...patch })),
    // Το logo αντιγράφεται στην εφαρμογή ως PNG, ώστε να μη χαθεί αν μετακινηθεί το αρχικό.
    setLogo: (source: string) => updateSettings(async current => {
      await fs.mkdir(root, { recursive: true })
      const info = await sharp(source).rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true })
        .png().toFile(logoPath + '.tmp')
      await fs.rename(logoPath + '.tmp', logoPath)
      return { ...current, logo: { width: info.width, height: info.height, rev: Date.now() } }
    }),
    removeLogo: () => updateSettings(async current => {
      await fs.rm(logoPath, { force: true })
      return { ...current, logo: null }
    }),
    thumbPath: (id: string, photo: string) => serial(() => thumbPath(id, photo)),
    idle: () => queue.catch(() => {}),

    // Σε σειρά με τις αποθηκεύσεις, για να μην υπολογίζεται δύο φορές η ίδια αφαίρεση.
    preview: (id: string, photo: string, ops: Op[] = [], detailed = false) => serial(async () => {
      const entry = await find(id, photo)
      return sourcePixels(await raw(entry, photo), patchesOf(entry, photo), sanitizeOps(ops), detailed ? 2560 : 1280)
    }),

    autoStraighten: async (id: string, photo: string, lens: number) =>
      straightenOf(await raw(await find(id, photo), photo), lens),

    saveEdit: (id: string, photo: string, edit: Edit) => serial(async () => {
      let entry = await find(id, photo)
      const clean = sanitize(edit)
      // Χωρίς πραγματική αλλαγή δεν ξανανοίγει ένα exported διαμέρισμα.
      const current = entry.apartment.edits?.[photo]
      if (JSON.stringify(sanitize(current)) === JSON.stringify(clean)) return entry.apartment
      entry = await editable(entry)
      return write(entry, await putEdit(entry, entry.apartment, photo, clean))
    }),

    reorder: (id: string, photos: string[]) => serial(async () => {
      let entry = await find(id)
      if (!isReorder(entry.apartment.photos, photos)) throw new Error('The order was not saved because the photos have changed.')
      if (photos.join('\n') === entry.apartment.photos.join('\n')) return entry.apartment
      entry = await editable(entry)
      return write(entry, { ...entry.apartment, photos })
    }),

    setListing: (id: string, photo: string, excluded: boolean) => serial(async () => {
      let entry = await find(id, photo)
      const noListing = toggle(entry.apartment.noListing, photo, excluded === true)
      if (contentKey({ ...entry.apartment, noListing }) === contentKey(entry.apartment)) return entry.apartment
      entry = await editable(entry)
      return write(entry, { ...entry.apartment, noListing })
    }),

    // Auto settings: φως και ίσιωμα. Το crop και η διόρθωση φακού του χρήστη μένουν.
    auto: (id: string, photos: string[]): Promise<AutoResult> => serial(async () => {
      const entry = await editable(await find(id))
      let next = entry.apartment
      const failed: string[] = []
      for (const photo of photos.filter(p => next.photos.includes(p))) {
        try {
          const current = sanitize(next.edits?.[photo])
          const file = await raw(entry, photo)
          const tone = autoTone(await loadPixels(file, 600))
          const straighten = await straightenOf(file, current.lens)
          next = await putEdit(entry, next, photo, { ...current, ...tone, straighten })
        } catch {
          failed.push(photo)
        }
      }
      return { apartment: await write(entry, next), failed }
    }),

    // Στέλνει μία φωτογραφία του διαμερίσματος στον Κάδο.
    removePhoto: (id: string, photo: string) => serial(async () => {
      let entry = await find(id, photo)
      if (entry.apartment.photos.length === 1)
        throw new Error('This is the last photo. To remove it, delete the whole apartment.')
      entry = await editable(entry)
      await trash(await raw(entry, photo))
      const edits = { ...entry.apartment.edits }
      delete edits[photo]
      const next = await write(entry, {
        ...entry.apartment, edits, photos: entry.apartment.photos.filter(p => p !== photo),
        noListing: toggle(entry.apartment.noListing, photo, false)
      })
      await removeDir(thumbOf(entry, photo))
      await removeDir(patchesOf(entry, photo))
      return next
    }),

    create: (region: string, address: string, sources: string[]) => serial(async () => {
      const work = await workDir()
      region = canonicalRegion(region, (await list()).map(a => a.region))
      address = address.trim().replace(/\s+/g, ' ')
      if (!region || !address) throw new Error('Enter an area and a street.')
      const folder = wipFolder(work, { region, address } as Apartment)
      const existed = await exists(folder)
      const existing = existed ? await readWip(folder) : null
      // Φάκελος χωρίς φωτογραφίες συμπληρώνεται· αλλιώς δεν ανακατεύονται δύο διαμερίσματα.
      if (existed && (!existing || existing.apartment.photos.length || !sources.length))
        throw new Error(`“${address}, ${region}” is already in the WIP folder.`)
      const fresh: Apartment = existing?.apartment ?? { id: randomUUID(), region, address, photos: [], createdAt: new Date().toISOString() }
      const entry = wipEntry(folder, fresh)
      await writeApartment(entry.dir, fresh)
      // Χωρίς φωτογραφίες μένει άδειο: θα τις πάρει από τον φάκελο όταν μπουν εκεί.
      const result = await importPhotos(entry, sources)
      if (sources.length && !result.apartment.photos.length) {
        if (!existed) {
          await removeDir(entry.dir)
          await fs.rmdir(folder).then(() => fs.rmdir(path.dirname(folder))).catch(() => {})
        }
        throw new Error('None of the photos could be read.')
      }
      known.set(fresh.id, entry)
      return { ...result, apartment: await write(entry, result.apartment) }
    }),

    addPhotos: (id: string, sources: string[]) => serial(async () => {
      const entry = await editable(await find(id))
      const result = await importPhotos(entry, sources)
      return { ...result, apartment: await write(entry, result.apartment) }
    }),

    // Στον Κάδο πάει μόνο φάκελος εργασίας (WIP). Τα τελειωμένα είναι ό,τι υπάρχει στον DONE.
    remove: (id: string) => serial(async () => {
      const entry = await find(id)
      if (entry.exported) throw new Error('To remove a finished apartment, move its folder out of DONE.')
      const folder = entry.photosDir ?? entry.dir
      await trash(folder)
      if (entry.photosDir) await fs.rmdir(path.dirname(folder)).catch(() => {})
      await removeDir(path.join(cacheDir, path.basename(id)))
      known.delete(id)
    }),

    // Ο φάκελος του διαμερίσματος, για να ανοίξει στον Explorer ή στον Finder.
    folderOf: async (id: string) => {
      const entry = await find(id)
      return entry.exported ? doneFolder((await settings()).exportDir!, entry.apartment) : entry.photosDir ?? entry.dir
    },

    hasOutput: async (id: string) => {
      const entry = await find(id)
      // Όσες έφτιαξε η ίδια η εφαρμογή αντικαθίστανται χωρίς ερώτηση.
      return !entry.exported && !!entry.photosDir && !entry.apartment.finished && hasOutput(entry.photosDir)
    }
  }
}
