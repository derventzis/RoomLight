import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { createStore } from '../src/main/store.ts'
import { folderName } from '../src/main/exporter.ts'
import { NEUTRAL } from '../src/shared/edit.ts'

const tree = async (dir: string) =>
  (await fs.readdir(dir, { recursive: true, withFileTypes: true }))
    .filter(e => e.isFile())
    .map(e => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/'))
    .sort()

// Δύο φάκελοι WIP/DONE και μια «συσκευή» με τρεις φωτογραφίες.
async function setup(t: TestContext) {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'export-test-'))
  t.after(() => fs.rm(work, { recursive: true, force: true }))
  const sources: string[] = []
  for (const name of ['a', 'b', 'c']) {
    sources.push(path.join(work, name + '.jpg'))
    await sharp({ create: { width: 400, height: 300, channels: 3, background: '#808080' } }).jpeg().toFile(sources.at(-1)!)
  }
  const wip = path.join(work, 'wip'), done = path.join(work, 'done')
  await fs.mkdir(wip)
  await fs.mkdir(done)
  const clock = { now: Date.now() }
  const device = async (name: string) => {
    const store = createStore(path.join(work, name), () => clock.now)
    await store.saveSettings({ workDir: wip, exportDir: done })
    return store
  }
  return { work, wip, done, sources, device, clock, store: await device('data') }
}

const crop = { ...NEUTRAL, crop: { x: 0, y: 0, w: 0.5, h: 1 } }

test('WIP → Save & Export → DONE → διόρθωση → ξανά DONE', async t => {
  const { work, wip, done, sources, store, device, clock } = await setup(t)
  const logo = path.join(work, 'logo.png')
  await sharp({ create: { width: 100, height: 50, channels: 4, background: '#ff0000' } }).png().toFile(logo)
  await store.setLogo(logo)
  await store.saveSettings({ watermark: { size: 25, position: 'bottom-right', opacity: 100 } })

  const { apartment: { id } } = await store.create('Λαμία', 'Δοκιμής 26 (1234)', sources)
  assert.equal((await fs.readdir(wip)).length, 1)
  await store.saveEdit(id, 'a.jpg', crop)
  await store.setListing(id, 'b.jpg', true)

  // Μια δεύτερη συσκευή με τους ίδιους φακέλους βλέπει τις αλλαγές.
  const other = await device('other')
  assert.deepEqual((await other.list()).map(a => [a.address, a.noListing]), [['Δοκιμής 26 (1234)', ['b.jpg']]])

  const result = await store.saveAndExit(id, () => {})
  assert.equal(result.path, path.join(done, 'Λαμία', 'Δοκιμής 26 (1234)'))
  assert.deepEqual(await fs.readdir(wip), [], 'φεύγει από το WIP')
  assert.deepEqual(await tree(result.path), [
    '01.jpg', '02.jpg', '03.jpg',
    'INTERNET/01.jpg', 'INTERNET/02.jpg', 'INTERNET/03.jpg', 'INTERNET/AGGELIA/01.jpg', 'INTERNET/AGGELIA/02.jpg',
    'WATERMARK/01.jpg', 'WATERMARK/02.jpg', 'WATERMARK/03.jpg', 'WATERMARK/AGGELIA/01.jpg', 'WATERMARK/AGGELIA/02.jpg'
  ])
  const file = (f: string) => path.join(result.path, f)
  assert.equal((await sharp(file('INTERNET/01.jpg')).metadata()).width, 200, 'το crop εφαρμόζεται')
  assert.deepEqual(await fs.readFile(file('01.jpg')), await fs.readFile(sources[0]), 'τα Raw μένουν αυτούσια')
  // Η άλλη συσκευή το βλέπει τελειωμένο, με τις μικρογραφίες και τις επεξεργασίες του.
  const [seen] = await other.list()
  assert.ok(seen.exported)
  assert.deepEqual(seen.noListing, ['b.jpg'])
  assert.equal(seen.edits?.['a.jpg'].crop?.w, 0.5)
  await fs.stat(await other.thumbPath(id, 'a.jpg'))
  assert.deepEqual(await fs.readdir(path.join(done, '.photoprep')), [id + '.json'])
  assert.deepEqual(await fs.readdir(path.join(work, 'data')).then(f => f.filter(n => n === 'exported')), [])

  // Άνοιγμα χωρίς αλλαγή: μένει exported.
  await store.saveEdit(id, 'a.jpg', crop)
  await store.preview(id, 'c.jpg')
  assert.deepEqual(await fs.readdir(wip), [])

  // Με την πρώτη αλλαγή γυρίζει στα WIP, ενώ ο τελικός φάκελος μένει ως έχει.
  await fs.writeFile(file('σημείωση.txt'), 'δική μου')
  const changed = await store.reorder(id, ['c.jpg', 'b.jpg', 'a.jpg'])
  assert.equal(changed.exported, undefined)
  assert.equal((await fs.readdir(wip)).length, 1)
  assert.equal((await store.list()).length, 1)
  await fs.stat(file('03.jpg'))

  const again = await store.saveAndExit(id, () => {})
  assert.equal(again.path, result.path, 'αντικαθιστά τον ίδιο φάκελο')
  assert.deepEqual(await fs.readdir(path.join(done, 'Λαμία')), ['Δοκιμής 26 (1234)'])
  assert.equal((await sharp(file('INTERNET/03.jpg')).metadata()).width, 200, 'η a πήγε τρίτη')
  await fs.stat(file('σημείωση.txt'))

  // Ξανά Save & Export χωρίς αλλαγή (πηγή είναι ο ίδιος ο DONE).
  await store.saveAndExit(id, () => {})
  assert.deepEqual(await fs.readFile(file('03.jpg')), await fs.readFile(sources[0]))

  // Ο τελικός φάκελος μεταφέρεται αλλού: φεύγει από τη λίστα, αλλά τα στοιχεία κρατιούνται μία μέρα.
  const index = path.join(done, '.photoprep', id + '.json')
  const moved = path.join(work, 'moved')
  await other.list()
  await fs.rename(result.path, moved)
  assert.equal((await store.list()).length, 0)
  assert.equal((await other.list()).length, 0)
  await fs.stat(index)
  await fs.rename(moved, result.path) // γύρισε πίσω: εμφανίζεται πάλι
  assert.equal((await store.list()).length, 1)

  await fs.rename(result.path, moved)
  await store.list()
  clock.now += 25 * 60 * 60 * 1000
  // Συσκευή που δεν τον έχει δει ποτέ δεν σβήνει τίποτα.
  await (await device('fresh')).list()
  await fs.stat(index)
  await store.list()
  await assert.rejects(fs.stat(index))
  assert.equal((await store.list()).length, 0)

  // Νέο διαμέρισμα στην ίδια διεύθυνση δεν πατάει υπάρχοντα φάκελο.
  await fs.rename(moved, result.path)
  const { apartment: second } = await store.create('Λαμία', 'Δοκιμής 26 (1234)', sources)
  assert.equal((await store.saveAndExit(second.id, () => {})).path, result.path + ' (2)')

  // Τελειωμένο δεν διαγράφεται από την εφαρμογή.
  await assert.rejects(store.remove(second.id), /DONE/)
})

test('διαγραφή μίας φωτογραφίας χωρίς να πειραχτεί το αρχικό αρχείο', async t => {
  const { sources, store } = await setup(t)
  const { apartment: { id } } = await store.create('Λαμία', 'Δοκιμής 26', sources.slice(0, 2))
  await store.setListing(id, 'a.jpg', true)
  const next = await store.removePhoto(id, 'a.jpg')
  assert.deepEqual(next.photos, ['b.jpg'])
  assert.deepEqual(next.noListing, [])
  await assert.rejects(store.thumbPath(id, 'a.jpg'))
  await fs.stat(sources[0])
  await assert.rejects(store.removePhoto(id, 'b.jpg'), /last photo/)
})

test('χωρίς φάκελο WIP, και μεταφορά των παλιών διαμερισμάτων', async t => {
  const { work, wip, sources } = await setup(t)
  const data = path.join(work, 'old')
  const store = createStore(data)
  await assert.rejects(store.create('Λαμία', 'Οδός 1', sources), /WIP/)

  const raw = path.join(data, 'apartments', 'abc', 'raw')
  await fs.mkdir(raw, { recursive: true })
  await fs.copyFile(sources[0], path.join(raw, 'a.jpg'))
  await fs.writeFile(path.join(data, 'apartments.json'), JSON.stringify(
    [{ id: 'abc', region: 'Λαμία', address: 'Παλιά 1', photos: ['a.jpg'], createdAt: '2026-01-01', saved: 'x' }]))
  await store.saveSettings({ workDir: wip })
  await store.migrate()
  assert.deepEqual((await store.list()).map(a => a.address), ['Παλιά 1'])
  await fs.stat(path.join(raw, 'a.jpg')) // τα παλιά δεν σβήνονται

  await store.saveSettings({ workDir: path.join(work, 'λείπει') })
  await assert.rejects(store.list(), /was not found/)
})

test('ονόματα φακέλων που δέχεται κάθε σύστημα', () => {
  assert.equal(folderName('Δοκιμής 26/Α: 2ος'), 'Δοκιμής 26-Α- 2ος')
  assert.equal(folderName('..'), '_')
  assert.equal(folderName('CON'), 'CON_')
})

test('τα τελειωμένα της προηγούμενης έκδοσης περνούν στον DONE', async t => {
  const { work, done, sources, store } = await setup(t)
  const target = path.join(done, 'Λαμία', 'Οδός 1')
  const local = path.join(work, 'data', 'exported', 'abc')
  await fs.mkdir(target, { recursive: true })
  await fs.mkdir(local, { recursive: true })
  await fs.copyFile(sources[0], path.join(target, '01.jpg'))
  await fs.writeFile(path.join(local, 'apartment.json'), JSON.stringify({
    id: 'abc', region: 'Λαμία', address: 'Οδός 1', photos: ['a.jpg'], createdAt: '2026-01-01', exported: '2026-01-02',
    donePath: target, published: [{ path: '01.jpg', size: (await fs.stat(sources[0])).size }]
  }))
  await store.migrate()
  await assert.rejects(fs.stat(local))
  assert.equal((await store.list())[0].folder, 'Λαμία/Οδός 1')
  assert.deepEqual(await fs.readdir(target), ['01.jpg'])
})

test('φάκελος του DONE χωρίς στοιχεία εμφανίζεται και ξανανοίγει', async t => {
  const { done, sources, store } = await setup(t)
  const fill = async (name: string, raw: string) => {
    const target = path.join(done, 'GLIFADA', name)
    await fs.mkdir(path.join(target, raw), { recursive: true })
    await fs.mkdir(path.join(target, 'Internet'))
    await fs.copyFile(sources[0], path.join(target, raw, '01.jpg'))
    await fs.copyFile(sources[1], path.join(target, raw, '02.jpg'))
    return target
  }
  const flat = await fill('EXAMPLE A 7', '')
  await fill('EXAMPLE B 1', 'Raw')
  await fs.mkdir(path.join(done, 'GLIFADA', 'άσχετος'))

  const items = await store.list()
  assert.deepEqual(items.map(a => a.address).sort(), ['EXAMPLE A 7', 'EXAMPLE B 1'])
  assert.ok(items.every(a => a.exported && a.region === 'GLIFADA' && a.photos.length === 2))
  for (const a of items) await fs.stat(await store.thumbPath(a.id, '01.jpg'))

  const { id } = items.find(a => a.address === 'EXAMPLE A 7')!
  await store.reorder(id, ['02.jpg', '01.jpg'])
  assert.equal((await store.list()).length, 2)
  assert.equal((await store.saveAndExit(id, () => {})).path, flat)
  assert.deepEqual(await fs.readFile(path.join(flat, '01.jpg')), await fs.readFile(sources[1]))
  assert.equal((await store.list()).length, 2)
})

test('Save & Export με webp: τα αρχεία δεν μένουν κλειδωμένα', { timeout: 20000 }, async t => {
  const { work, wip, store } = await setup(t)
  const source = path.join(work, 'w.webp')
  await sharp({ create: { width: 800, height: 600, channels: 3, background: '#888888' } }).webp().toFile(source)
  const { apartment: { id } } = await store.create('Λαμία', 'Οδός 2 (1234)', [source])
  await store.saveAndExit(id, () => {})
  assert.deepEqual(await fs.readdir(wip), [])
})
