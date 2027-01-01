// Όλα τα διαμερίσματα ζουν σε φακέλους που συγχρονίζονται, ώστε να τα βλέπει κάθε συσκευή.
//   WIP/<Περιοχή>/<Οδός>/{φωτογραφίες, .photoprep/{apartment.json, patches}}
//     Ο φάκελος μπορεί να έχει φτιαχτεί και από τον χρήστη: το .photoprep μπαίνει με την πρώτη αλλαγή.
//   WIP/<Περιοχή - Οδός [id]>/{apartment.json, raw, thumbs, patches}   παλιά διάταξη, διαβάζεται ακόμη
//   DONE/<Περιοχή>/<Οδός>/{01.jpg…, INTERNET, WATERMARK}     μόνο φωτογραφίες
//   DONE/.photoprep/<id>.json                                 σειρά και επεξεργασίες κάθε τελειωμένου
// Μικρογραφίες (και patches των τελειωμένων) φτιάχνονται τοπικά: userData/data/cache/<id>.
// Δεν υπάρχει κεντρική βάση: δύο συσκευές δεν γράφουν ποτέ στο ίδιο αρχείο για διαφορετικά διαμερίσματα.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { Apartment } from '../shared/types.ts'
import { contentKey, folderName, numbered } from './exporter.ts'

const JSON_NAME = 'apartment.json'
const INDEX = '.photoprep'
const IMAGE = /\.(jpe?g|png|webp|tiff?)$/i
const OUTPUT = ['INTERNET', 'WATERMARK']
const LEGACY = / \[[^\]]{1,8}\]$/ // όνομα φακέλου της παλιάς διάταξης
// Πόσο πρέπει να λείπει ο φάκελος ενός τελειωμένου πριν σβηστούν και τα στοιχεία του.
const GRACE = 24 * 60 * 60 * 1000

export interface Entry {
  apartment: Apartment
  dir: string // WIP: ο φάκελος εργασίας. Exported: η τοπική cache με μικρογραφίες και patches
  photosDir?: string // WIP/<Περιοχή>/<Οδός>: εκεί είναι οι φωτογραφίες, ενώ το dir είναι το .photoprep μέσα του
  exported: boolean
  found?: boolean // τελειωμένο χωρίς αρχείο στο .photoprep: ξέρουμε μόνο ό,τι λέει ο φάκελός του
}

export const indexFile = (doneDir: string, id: string) => path.join(doneDir, INDEX, path.basename(id) + '.json')
export const doneFolder = (doneDir: string, a: Apartment) => path.join(doneDir, ...(a.folder ?? '').split('/'))

export function rawOf(e: Entry, photo: string, doneDir: string | null) {
  if (!e.exported) return path.join(e.photosDir ?? path.join(e.dir, 'raw'), path.basename(photo))
  const file = e.apartment.published?.[e.apartment.photos.indexOf(photo)]
  if (!doneDir || !file) throw new Error('The photo was not found in the DONE folder.')
  return path.join(doneFolder(doneDir, e.apartment), file.path)
}
export const thumbOf = (e: Entry, photo: string) => path.join(e.dir, 'thumbs', path.basename(photo) + '.jpg')
export const patchesOf = (e: Entry, photo: string) => path.join(e.dir, 'patches', path.basename(photo))

export const exists = (file: string) => fs.stat(file).then(() => true, () => false)

// Τα προγράμματα sync κλειδώνουν για λίγο αρχεία στα Windows: ξαναδοκιμάζουμε.
export async function rename(from: string, to: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fs.rename(from, to)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (attempt >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '')) throw e
      await new Promise(resolve => setTimeout(resolve, attempt * 100))
    }
  }
}

export const remove = (target: string) => fs.rm(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })

// Σβήνει φάκελο εργασίας. Πρώτα το apartment.json, ώστε να φύγει από τη λίστα ακόμη κι αν κάποιο αρχείο
// μείνει κλειδωμένο (π.χ. από το πρόγραμμα sync). Ένα τέτοιο υπόλοιπο δεν αποτυγχάνει τη δουλειά.
export async function discard(dir: string) {
  await remove(path.join(dir, JSON_NAME))
  await remove(dir).catch(e => console.error(e))
}

async function writeJson(file: string, value: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file + '.tmp', JSON.stringify(value, null, 2))
  await rename(file + '.tmp', file)
}

// Στα Windows η τελεία δεν κρύβει τον φάκελο· στο macOS αρκεί.
async function hide(dir: string) {
  if (process.platform === 'win32') await new Promise(resolve => execFile('attrib', ['+h', dir], resolve))
}

export async function writeApartment(dir: string, apartment: Apartment) {
  const fresh = path.basename(dir) === INDEX && !await exists(dir)
  await writeJson(path.join(dir, JSON_NAME), apartment)
  if (fresh) await hide(dir)
}

export async function writeIndex(doneDir: string, apartment: Apartment) {
  await writeJson(indexFile(doneDir, apartment.id), apartment)
  await hide(path.join(doneDir, INDEX))
}

// null όταν λείπει ή δεν έχει κατέβει ακόμη ολόκληρο από το sync.
export async function readJson(file: string, empty = false): Promise<Apartment | null> {
  try {
    const a = JSON.parse(await fs.readFile(file, 'utf8'))
    const ok = typeof a?.id === 'string' && typeof a.region === 'string' && typeof a.address === 'string'
      && Array.isArray(a.photos) && (empty || a.photos.length > 0) && a.photos.every((p: unknown) => typeof p === 'string')
    return ok ? a : null
  } catch {
    return null
  }
}

export const readApartment = (dir: string) => readJson(path.join(dir, JSON_NAME))

async function subfolders(dir: string) {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  return entries.filter(e => e.isDirectory() && !e.name.startsWith('.') && !e.name.endsWith('.tmp'))
    .map(e => path.join(dir, e.name))
}

export async function scanWip(workDir: string): Promise<Entry[]> {
  const found: Entry[] = []
  const used = new Set<string>()
  for (const dir of await subfolders(workDir)) {
    const old = await readApartment(dir)
    if (old) found.push({ apartment: { ...old, exported: undefined }, dir, exported: false })
    else if (!LEGACY.test(path.basename(dir))) {
      for (const inner of await subfolders(dir)) {
        const entry = await readWip(inner)
        if (!entry) continue
        // Φάκελος που αντιγράφηκε μαζί με τα στοιχεία του: είναι άλλο διαμέρισμα και θέλει δική του ταυτότητα.
        if (used.has(entry.apartment.id)) entry.apartment.id = await folderId(inner)
        used.add(entry.apartment.id)
        found.push(entry)
      }
    }
  }
  return found
}

// Με την ημερομηνία δημιουργίας, ώστε νέος φάκελος στην ίδια διεύθυνση να μην περνάει για τον παλιό που έφυγε.
const folderId = async (folder: string) => 'wip-' + createHash('sha1')
  .update(JSON.stringify([path.basename(path.dirname(folder)), path.basename(folder), (await fs.stat(folder)).birthtimeMs]))
  .digest('hex').slice(0, 16)

export const wipEntry = (folder: string, apartment: Apartment): Entry =>
  ({ apartment, dir: path.join(folder, INDEX), photosDir: folder, exported: false })

// Το διαμέρισμα όπως είναι τώρα στον φάκελό του. Οι φωτογραφίες είναι όσες υπάρχουν εκεί: ό,τι προσθέσει
// ο χρήστης με τον Explorer μπαίνει στο τέλος της σειράς, και ό,τι σβήσει φεύγει.
export async function readWip(folder: string): Promise<Entry | null> {
  try {
    const saved = await readJson(path.join(folder, INDEX, JSON_NAME), true)
    const files = (await fs.readdir(folder, { withFileTypes: true }))
      .filter(e => e.isFile() && IMAGE.test(e.name) && !e.name.startsWith('.')).map(e => e.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    // Η γραφή του χρήστη κρατιέται (π.χ. «26/Α»), εκτός αν ο φάκελος μετονομάστηκε.
    const label = (dir: string, text?: string) => {
      const name = path.basename(dir).normalize('NFC')
      return text && [name, name.replace(/ \(\d{1,2}\)$/, '')].includes(folderName(text).normalize('NFC')) ? text : name
    }
    const known = saved?.photos.filter(p => files.includes(p)) ?? []
    const photos = [...known, ...files.filter(f => !known.includes(f))]
    // Αλλαγή μέσα στην εφαρμογή σημαίνει ότι οι τελικές φωτογραφίες του φακέλου δεν ισχύουν πια.
    const changed = Object.keys(saved?.edits ?? {}).length || saved?.noListing?.length || photos.join('\n') !== files.join('\n')
    // Τελειωμένο μένει όσο οι τελικές του αντιστοιχούν στις τωρινές φωτογραφίες και επεξεργασίες.
    const waiting = !!saved?.finished && saved.finished.key === contentKey({ ...saved, photos })
      && (await countImages(folder, 'INTERNET') ?? 0) >= photos.length
    return wipEntry(folder, {
      ...saved,
      id: saved?.id ?? await folderId(folder),
      region: label(path.dirname(folder), saved?.region), address: label(folder, saved?.address),
      photos, waiting: waiting || undefined,
      ready: changed || saved?.finished ? undefined : await readyOutput(folder, photos.length),
      createdAt: saved?.createdAt ?? (await fs.stat(folder)).birthtime.toISOString(),
      exported: undefined
    })
  } catch {
    return null // σβήστηκε ή κλειδώθηκε την ώρα που το διαβάζαμε
  }
}

// Τελικές φωτογραφίες που υπήρχαν ήδη στον φάκελο εργασίας, φτιαγμένες έξω από την εφαρμογή. null: δεν υπάρχει ο φάκελος.
const countImages = (folder: string, ...sub: string[]) => fs.readdir(path.join(folder, ...sub))
  .then(files => files.filter(f => IMAGE.test(f) && !f.startsWith('.')).length, () => null)

export async function hasOutput(folder: string) {
  for (const name of OUTPUT) if (await countImages(folder, name)) return true
  return false
}

// Έτοιμο είναι όταν κάθε πρωτότυπο έχει την τελική του. Από την Αγγελία μπορεί να λείπουν μερικές, όχι όλες.
async function readyOutput(folder: string, total: number): Promise<Apartment['ready']> {
  if (!total || await countImages(folder, 'INTERNET') !== total) return undefined
  const [listing, watermark, marked] = await Promise.all([
    countImages(folder, 'INTERNET', 'AGGELIA'), countImages(folder, 'WATERMARK'), countImages(folder, 'WATERMARK', 'AGGELIA')])
  const complete = listing && (watermark === null || (watermark === total && marked === listing))
  return complete ? { internet: total, listing, watermark: watermark ?? 0 } : undefined
}

async function freeFolder(base: string) {
  let folder = base
  for (let i = 2; await exists(folder); i++) folder = `${base} (${i})`
  return folder
}

// Βάζει τις νέες τελικές φωτογραφίες μέσα στον φάκελο εργασίας, δίπλα στα πρωτότυπα, που δεν αλλάζουν.
export async function placeOutput(built: string, entry: Entry, trash: (target: string) => Promise<void>) {
  const folder = entry.photosDir!
  const stage = (name: string) => path.join(folder, `.${name}.tmp`)
  const made: string[] = []
  for (const name of OUTPUT) {
    await remove(stage(name))
    if (!await exists(path.join(built, name))) continue
    await fs.cp(path.join(built, name), stage(name), { recursive: true })
    made.push(name)
  }
  for (const name of await outputDirs(folder)) {
    const old = path.join(folder, name)
    await trash(old).catch(async e => {
      // Χωρίς Κάδο σβήνονται μόνο όσες έφτιαξε η εφαρμογή. Του χρήστη μένουν στην άκρη.
      console.error(e)
      if (entry.apartment.finished) await remove(old)
      else await rename(old, await freeFolder(`${old} (old)`))
    })
  }
  for (const name of made) await rename(stage(name), path.join(folder, name))
}

const outputDirs = async (folder: string) => (await fs.readdir(folder, { withFileTypes: true }))
  .filter(e => e.isDirectory() && OUTPUT.includes(e.name.toUpperCase())).map(e => e.name)

// Στήνει τον τελικό φάκελο από όσα έφτιαξε ήδη το Save & Export, χωρίς να ξαναφτιάξει τις φωτογραφίες.
export async function collectOutput(entry: Entry, built: string): Promise<string[]> {
  const folder = entry.photosDir!, { photos } = entry.apartment
  await remove(built)
  await fs.mkdir(built, { recursive: true })
  for (const name of await outputDirs(folder))
    await fs.cp(path.join(folder, name), path.join(built, name.toUpperCase()), { recursive: true })
  const rawFiles = photos.map((photo, i) => numbered(photo, i, photos.length))
  for (const [i, photo] of photos.entries()) await fs.copyFile(path.join(folder, photo), path.join(built, rawFiles[i]))
  return rawFiles
}

// Ένα έτοιμο διαμέρισμα περνάει στον DONE όπως είναι: ίδια αρχεία, ίδια ονόματα.
export async function moveToDone(entry: Entry, doneDir: string, trash: (target: string) => Promise<void>): Promise<Apartment> {
  const from = entry.photosDir!, { apartment } = entry
  const target = await freeFolder(path.join(doneDir, folderName(apartment.region), folderName(apartment.address)))
  await fs.mkdir(path.dirname(target), { recursive: true })
  try {
    await rename(from, target)
  } catch (e) {
    // Άλλος δίσκος ή κλειδωμένο αρχείο: ολόκληρο αντίγραφο, και μετά το παλιό στον Κάδο.
    if (!['EXDEV', 'EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
    const stage = target + '.tmp'
    await remove(stage)
    await fs.cp(from, stage, { recursive: true })
    await rename(stage, target)
    await trash(from)
  }
  await remove(path.join(target, INDEX))
  await fs.rmdir(path.dirname(from)).catch(() => {}) // μόνο αν άδειασε η περιοχή
  const published = await Promise.all(apartment.photos.map(async p => ({ path: p, size: (await fs.stat(path.join(target, p))).size })))
  const record: Apartment = { ...apartment, ready: undefined, published, exported: new Date().toISOString(),
    folder: path.relative(doneDir, target).split(path.sep).join('/') }
  await writeIndex(doneDir, record)
  return record
}

// Ό,τι άλλο έχει βάλει ο χρήστης στον φάκελο εργασίας (π.χ. βίντεο) ακολουθεί το διαμέρισμα στον DONE.
export async function carryExtras(entry: Entry, target: string) {
  for (const name of await fs.readdir(entry.photosDir!)) {
    if (name.startsWith('.') || /^(desktop\.ini|thumbs\.db)$/i.test(name)) continue
    if (OUTPUT.includes(name.toUpperCase()) || entry.apartment.photos.includes(name)) continue
    await fs.cp(path.join(entry.photosDir!, name), path.join(target, name), { recursive: true, force: false })
  }
}

export function inside(child: string, parent: string) {
  const rel = path.relative(parent, child)
  return !rel.startsWith('..') && !path.isAbsolute(rel)
}

// Πόσα από τα αρχεία που γράψαμε βρίσκονται ακόμη στη θέση τους (με το ίδιο μέγεθος).
async function present(target: string, published: Apartment['published']) {
  let count = 0
  for (const file of published ?? []) {
    const stat = await fs.stat(path.join(target, file.path)).catch(() => null)
    if (stat?.size === file.size) count++
  }
  return count
}

// Ο φάκελος είναι «ο δικός μας» μόνο αν υπάρχουν όλα: μπορεί να μεταφέρθηκε και στο ίδιο όνομα να μπήκε άλλο.
export const isOurs = async (doneDir: string, a: Apartment) => !!a.folder && !!a.published?.length
  && inside(doneFolder(doneDir, a), doneDir) && await present(doneFolder(doneDir, a), a.published) === a.published.length

// Φάκελος διαμερίσματος χωρίς στοιχεία: εμφανίζεται από τις φωτογραφίες του, αν έχει και υποφάκελο INTERNET.
async function describe(doneDir: string, dir: string): Promise<Apartment | null> {
  const inner = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  if (!inner.some(e => e.isDirectory() && e.name.toUpperCase() === 'INTERNET')) return null
  const images = async (sub: string) => (await fs.readdir(path.join(dir, sub)).catch(() => [] as string[]))
    .filter(n => IMAGE.test(n))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  let prefix = '', photos = await images('')
  if (!photos.length) { prefix = 'Raw'; photos = await images(prefix) } // παλιά διάταξη
  if (!photos.length) return null
  const published = await Promise.all(photos.map(async p =>
    ({ path: path.posix.join(prefix, p), size: (await fs.stat(path.join(dir, prefix, p))).size })))
  const folder = path.relative(doneDir, dir).split(path.sep).join('/')
  const date = (await fs.stat(dir)).mtime.toISOString()
  return {
    id: 'dir-' + createHash('sha1').update(folder).digest('hex').slice(0, 16),
    region: path.basename(path.dirname(dir)), address: path.basename(dir),
    photos, published, folder, createdAt: date, exported: date
  }
}

// Τα τελειωμένα, όπως βρίσκονται στον DONE. Όσων ο φάκελος αφαιρέθηκε δεν εμφανίζονται, και μετά από μία
// μέρα σβήνονται τα στοιχεία τους. Σβήνει μόνο συσκευή που τον έχει δει ολόκληρο, ώστε ένας φάκελος
// που δεν έχει κατέβει ακόμη από το sync να μη θεωρηθεί διαγραμμένος.
export async function scanDone(doneDir: string, cacheDir: string, seenFile: string, now: number): Promise<Entry[]> {
  const names = await fs.readdir(path.join(doneDir, INDEX)).catch(() => [] as string[])
  const seen: Record<string, number> = await fs.readFile(seenFile, 'utf8').then(JSON.parse).catch(() => ({}))
  const before = JSON.stringify(seen)
  const found: Entry[] = []
  const claimed = new Set<string>() // φάκελοι που ανήκουν σε κάποιο αρχείο στοιχείων
  for (const name of names.filter(n => n.endsWith('.json'))) {
    const file = path.join(doneDir, INDEX, name)
    const apartment = await readJson(file)
    if (!apartment) continue
    const id = path.basename(apartment.id)
    if (await present(doneFolder(doneDir, apartment), apartment.published)) claimed.add(doneFolder(doneDir, apartment))
    if (await isOurs(doneDir, apartment)) {
      seen[id] = 0 // 0: είναι στη θέση του, αλλιώς από πότε λείπει
      found.push({ apartment: { ...apartment, exported: apartment.exported ?? apartment.createdAt }, dir: path.join(cacheDir, id), exported: true })
    } else if (id in seen && !await present(doneFolder(doneDir, apartment), apartment.published)) {
      seen[id] ||= now
      if (now - seen[id] < GRACE) continue
      await remove(file)
      await remove(path.join(cacheDir, id))
      delete seen[id]
    }
  }
  for (const region of await subfolders(doneDir)) {
    for (const dir of await subfolders(region)) {
      const apartment = claimed.has(dir) ? null : await describe(doneDir, dir)
      if (apartment) found.push({ apartment, dir: path.join(cacheDir, apartment.id), exported: true, found: true })
    }
  }
  if (JSON.stringify(seen) !== before) await writeJson(seenFile, seen)
  return found
}

export const wipFolder = (workDir: string, a: Apartment) => path.join(workDir, folderName(a.region), folderName(a.address))
export const legacyFolder = (workDir: string, a: Apartment) =>
  path.join(workDir, `${folderName(a.region)} - ${folderName(a.address)} [${a.id.slice(0, 8)}]`)

// Ξαναγυρίζει ένα τελειωμένο διαμέρισμα στο WIP. Ο τελικός φάκελος μένει μέχρι το επόμενο Save & Export.
export async function reopen(entry: Entry, doneDir: string, workDir: string): Promise<Entry> {
  const apartment: Apartment = { ...entry.apartment, exported: undefined, folder: undefined, published: undefined }
  const folder = await freeFolder(wipFolder(workDir, apartment))
  const tmp = folder + '.tmp', data = path.join(tmp, INDEX)
  await remove(tmp)
  await fs.mkdir(tmp, { recursive: true })
  for (const photo of apartment.photos) await fs.copyFile(rawOf(entry, photo, doneDir), path.join(tmp, path.basename(photo)))
  await writeApartment(data, apartment)
  if (await exists(path.join(entry.dir, 'patches')))
    await fs.cp(path.join(entry.dir, 'patches'), path.join(data, 'patches'), { recursive: true })
  await rename(tmp, folder)
  return wipEntry(folder, apartment)
}

// Τοποθετεί τους έτοιμους φακέλους στον DONE. Αν υπάρχει ήδη προηγούμενη έκδοση του ίδιου διαμερίσματος,
// αντικαθίστανται μόνο τα δικά μας αρχεία: ό,τι άλλο έβαλε εκεί ο χρήστης μένει.
export async function publish(
  built: string, rawFiles: string[], doneDir: string, apartment: Apartment, previous: Apartment | null
): Promise<{ folder: string; published: NonNullable<Apartment['published']> }> {
  const published: { path: string; size: number }[] = []
  for (const name of rawFiles) published.push({ path: name, size: (await fs.stat(path.join(built, name))).size })

  const replace = !!previous && await isOurs(doneDir, previous)
  let target = replace ? doneFolder(doneDir, previous!) : ''
  if (!replace) {
    target = await freeFolder(path.join(doneDir, folderName(apartment.region), folderName(apartment.address)))
  }
  const result = { folder: path.relative(doneDir, target).split(path.sep).join('/'), published }
  const stage = target + '.tmp'
  await remove(stage)
  await fs.cp(built, stage, { recursive: true })
  if (!replace) {
    await rename(stage, target)
    return result
  }
  for (const file of previous!.published!) await remove(path.join(target, file.path))
  await fs.rmdir(path.join(target, 'Raw')).catch(() => {}) // παλιάς διάταξης, μόνο αν άδειασε
  for (const name of ['INTERNET', 'WATERMARK']) {
    const current = path.join(target, name), old = current + '.old'
    await remove(old)
    if (await exists(current)) await rename(current, old)
    if (await exists(path.join(stage, name))) await rename(path.join(stage, name), current)
    await remove(old)
  }
  for (const name of rawFiles) await rename(path.join(stage, name), path.join(target, name))
  await remove(stage)
  return result
}

// Η προηγούμενη έκδοση κρατούσε τα τελειωμένα μέσα στην εφαρμογή: γράφονται στον DONE και φεύγει το διπλό αντίγραφο.
export async function adoptLocal(localDir: string, doneDir: string, cacheDir: string) {
  for (const dir of await subfolders(localDir)) {
    const old = await readApartment(dir) as (Apartment & { donePath?: string }) | null
    if (!old?.donePath || !inside(old.donePath, doneDir)) continue
    const { donePath, ...rest } = old
    const apartment: Apartment = { ...rest, folder: path.relative(doneDir, donePath).split(path.sep).join('/') }
    if (!await isOurs(doneDir, apartment)) continue
    if (!await exists(indexFile(doneDir, apartment.id))) await writeIndex(doneDir, apartment)
    const patches = path.join(dir, 'patches')
    if (await exists(patches))
      await fs.cp(patches, path.join(cacheDir, path.basename(apartment.id), 'patches'), { recursive: true })
    await remove(dir)
  }
}
