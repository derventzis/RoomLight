import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { createStore } from '../src/main/store.ts'
import { NEUTRAL } from '../src/shared/edit.ts'

// Ο φάκελος WIP όπως τον οργανώνει ο χρήστης μόνος του: <Περιοχή>/<Οδός>/ με τις φωτογραφίες χύμα.
async function setup(t: TestContext) {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'wip-test-'))
  t.after(() => fs.rm(work, { recursive: true, force: true }))
  const wip = path.join(work, 'wip'), done = path.join(work, 'done'), bin = path.join(work, 'bin')
  for (const dir of [wip, done, bin]) await fs.mkdir(dir)
  const photo = async (file: string, background = '#808080') => {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await sharp({ create: { width: 400, height: 300, channels: 3, background } }).jpeg().toFile(file)
    return file
  }
  const trash = async (target: string) => { await fs.rename(target, path.join(bin, (await fs.readdir(bin)).includes(path.basename(target)) ? `${Date.now()}` : path.basename(target))) }
  const device = async (name: string, throwAway = trash) => {
    const store = createStore(path.join(work, name), undefined, throwAway)
    await store.saveSettings({ workDir: wip, exportDir: done })
    return store
  }
  const flat = path.join(wip, 'ALIMOS', 'SAMPLE 38 (1234)')
  await photo(path.join(flat, '2.jpeg'), '#222222')
  await photo(path.join(flat, '10.jpeg'), '#aaaaaa')
  await photo(path.join(flat, 'INTERNET', 'old.jpeg'))
  await fs.writeFile(path.join(flat, 'tour.mp4'), 'video')
  await fs.writeFile(path.join(flat, 'desktop.ini'), 'x')
  return { work, wip, done, bin, photo, device, flat, store: await device('data') }
}
const names = async (dir: string) => (await fs.readdir(dir)).sort()

test('υπάρχων φάκελος του WIP εμφανίζεται, επεξεργάζεται και εξάγεται χωρίς να χαθεί τίποτα', async t => {
  const { done, bin, photo, device, flat, store } = await setup(t)
  const before = await names(flat)
  const [found] = await store.list()
  assert.deepEqual([found.region, found.address, found.photos, found.exported], ['ALIMOS', 'SAMPLE 38 (1234)', ['2.jpeg', '10.jpeg'], undefined])
  await fs.stat(await store.thumbPath(found.id, '2.jpeg'))
  await store.preview(found.id, '2.jpeg')
  assert.deepEqual(await names(flat), before, 'το άνοιγμα δεν γράφει τίποτα στον φάκελο')

  const original = await fs.readFile(path.join(flat, '2.jpeg'))
  await store.saveEdit(found.id, '2.jpeg', { ...NEUTRAL, crop: { x: 0, y: 0, w: 0.5, h: 1 } })
  await store.reorder(found.id, ['10.jpeg', '2.jpeg'])
  assert.deepEqual(await fs.readFile(path.join(flat, '2.jpeg')), original)

  // Φωτογραφία που μπήκε από τον Explorer πάει στο τέλος. Τη βλέπει και η άλλη συσκευή, με τις επεξεργασίες.
  await photo(path.join(flat, '1.jpeg'))
  const [seen] = await (await device('other')).list()
  assert.equal(seen.id, found.id)
  assert.deepEqual(seen.photos, ['10.jpeg', '2.jpeg', '1.jpeg'])
  assert.equal(seen.edits?.['2.jpeg'].crop?.w, 0.5)

  await store.removePhoto(found.id, '1.jpeg')
  assert.deepEqual(await names(bin), ['1.jpeg'], 'στον Κάδο, όχι οριστική διαγραφή')
  assert.ok(await store.hasOutput(found.id))

  const { path: target } = await store.saveAndExit(found.id, () => {})
  assert.equal(target, path.join(done, 'ALIMOS', 'SAMPLE 38 (1234)'))
  assert.deepEqual(await fs.readFile(path.join(target, '02.jpeg')), original)
  assert.equal(await fs.readFile(path.join(target, 'tour.mp4'), 'utf8'), 'video')
  await fs.stat(path.join(bin, 'SAMPLE 38 (1234)', 'INTERNET', 'old.jpeg'))
  const items = await store.list()
  assert.deepEqual([items.length, !!items[0].exported], [1, true])

  // Νέος φάκελος στην ίδια διεύθυνση είναι άλλο διαμέρισμα και δεν πατάει το προηγούμενο.
  await photo(path.join(flat, 'new.jpeg'))
  const next = (await store.list()).find(a => !a.exported)!
  assert.notEqual(next.id, found.id)
  assert.equal((await store.saveAndExit(next.id, () => {})).path, target + ' (2)')
})

test('χωρίς Κάδο φεύγουν από το WIP μόνο όσα πήγαν στον DONE', async t => {
  const { device, flat } = await setup(t)
  const store = await device('nobin', async () => { throw new Error('no bin') })
  const [{ id }] = await store.list()
  await assert.rejects(store.remove(id), /no bin/)
  await assert.rejects(store.removePhoto(id, '2.jpeg'), /no bin/)
  assert.equal((await store.list())[0].photos.length, 2)
  await store.saveAndExit(id, () => {})
  assert.deepEqual(await names(flat), ['INTERNET', 'desktop.ini', 'tour.mp4'])
})

test('νέο διαμέρισμα χωρίς φωτογραφίες τις παίρνει μετά από τον φάκελό του', async t => {
  const { work, wip, photo, store } = await setup(t)
  const { apartment } = await store.create('alimos', 'Sample 1/3', [])
  assert.equal(apartment.region, 'ALIMOS', 'ίδια περιοχή με την υπάρχουσα')
  const folder = path.join(wip, 'ALIMOS', 'Sample 1-3')
  assert.equal(await store.folderOf(apartment.id), folder)
  assert.deepEqual((await store.list()).find(a => a.id === apartment.id)?.photos, [])
  await assert.rejects(store.saveAndExit(apartment.id, () => {}), /no photos/)
  await assert.rejects(store.create('ALIMOS', 'Sample 1/3', []), /already in the WIP/)

  await photo(path.join(folder, 'x.jpeg'))
  const filled = (await store.list()).find(a => a.id === apartment.id)!
  assert.deepEqual([filled.address, filled.photos], ['Sample 1/3', ['x.jpeg']])
  const source = await photo(path.join(work, 'x.jpeg'))
  await assert.rejects(store.create('ALIMOS', 'Sample 1/3', [source]), /already in the WIP/)
  assert.deepEqual((await store.addPhotos(apartment.id, [source])).apartment.photos, ['x.jpeg', 'x (2).jpeg'])

  // Άδειος φάκελος που υπήρχε ήδη συμπληρώνεται. Αρχείο που δεν διαβάζεται δεν αφήνει υπόλοιπα.
  await fs.mkdir(path.join(wip, 'VOULA', 'SAMPLE 9'), { recursive: true })
  assert.deepEqual((await store.create('VOULA', 'SAMPLE 9', [source])).apartment.photos, ['x.jpeg'])
  const bad = path.join(work, 'bad.jpg')
  await fs.writeFile(bad, 'όχι εικόνα')
  await assert.rejects(store.create('VARI', 'SAMPLE 1', [bad]), /None of the photos/)
  assert.deepEqual(await names(wip), ['ALIMOS', 'VOULA'])
})

test('φάκελος που αντιγράφηκε ή μετονομάστηκε στον Explorer', async t => {
  const { wip, flat, store } = await setup(t)
  const [{ id }] = await store.list()
  await store.reorder(id, ['10.jpeg', '2.jpeg'])
  await fs.cp(flat, path.join(wip, 'ALIMOS', 'SAMPLE 8'), { recursive: true })
  const both = await store.list()
  assert.equal(new Set(both.map(a => a.id)).size, 2)
  assert.deepEqual(both.map(a => a.address).sort(), ['SAMPLE 38 (1234)', 'SAMPLE 8'])
  await fs.rename(path.join(wip, 'ALIMOS'), path.join(wip, 'VOULA'))
  assert.ok((await store.list()).every(a => a.region === 'VOULA' && a.photos[0] === '10.jpeg'))
})

test('έτοιμο διαμέρισμα αναγνωρίζεται και περνάει στον DONE όπως είναι', async t => {
  const { wip, done, photo, flat, store } = await setup(t)
  assert.equal((await store.list())[0].ready, undefined, 'λείπουν τελικές φωτογραφίες')
  await photo(path.join(flat, 'INTERNET', 'old2.jpeg'))
  assert.equal((await store.list())[0].ready, undefined, 'λείπει η Αγγελία')
  await photo(path.join(flat, 'INTERNET', 'AGGELIA', '1.jpeg'))
  await fs.mkdir(path.join(flat, 'WATERMARK', 'AGGELIA'), { recursive: true })
  assert.equal((await store.list())[0].ready, undefined, 'άδειο WATERMARK')
  for (const name of ['1.jpg', '2.jpg', 'AGGELIA/1.jpg']) await photo(path.join(flat, 'WATERMARK', name))
  const [{ id, ready }] = await store.list()
  assert.deepEqual(ready, { internet: 2, listing: 1, watermark: 2 })

  // Αλλαγή μέσα στην εφαρμογή: οι τελικές δεν ισχύουν. Αν αναιρεθεί, ισχύουν ξανά.
  assert.equal((await store.saveEdit(id, '2.jpeg', { ...NEUTRAL, brightness: 20 })).ready, undefined)
  await assert.rejects(store.moveReady(id), /have changed/)
  await store.saveEdit(id, '2.jpeg', NEUTRAL)

  const target = path.join(done, 'ALIMOS', 'SAMPLE 38 (1234)')
  await photo(path.join(target, 'άλλο.jpeg')) // υπάρχων φάκελος στον DONE δεν πειράζεται
  const list = async (dir: string) => (await fs.readdir(dir, { recursive: true })).filter(f => !f.startsWith('.photoprep')).sort()
  const before = await list(flat), bytes = await fs.readFile(path.join(flat, 'INTERNET', 'old.jpeg'))
  assert.equal((await store.moveReady(id)).path, target + ' (2)')
  assert.deepEqual(await list(target + ' (2)'), before)
  assert.deepEqual(await fs.readFile(path.join(target + ' (2)', 'INTERNET', 'old.jpeg')), bytes)
  assert.deepEqual([await names(wip), await names(target)], [[], ['άλλο.jpeg']])
  const [moved] = await store.list()
  assert.deepEqual([moved.id, !!moved.exported, moved.ready], [id, true, undefined])
  await fs.stat(await store.thumbPath(id, '2.jpeg'))
})
