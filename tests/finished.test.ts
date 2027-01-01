import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { createStore } from '../src/main/store.ts'
import { NEUTRAL } from '../src/shared/edit.ts'

// Το Save & Export χωρίς κωδικό: το διαμέρισμα είναι Done, αλλά μένει στο WIP ώσπου να μπει ο κωδικός.
async function setup(t: TestContext, bin = true) {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'finished-test-'))
  t.after(() => fs.rm(work, { recursive: true, force: true }))
  const wip = path.join(work, 'wip'), done = path.join(work, 'done'), flat = path.join(wip, 'ALIMOS', 'SAMPLE 1')
  await fs.mkdir(flat, { recursive: true })
  await fs.mkdir(done)
  for (const [name, background] of [['a.jpg', '#222222'], ['b.jpg', '#aaaaaa']])
    await sharp({ create: { width: 400, height: 300, channels: 3, background } }).jpeg().toFile(path.join(flat, name))
  await fs.writeFile(path.join(flat, 'tour.mp4'), 'video')
  const device = async (name: string) => {
    const store = createStore(path.join(work, name), undefined, bin ? undefined : async () => { throw new Error('no bin') })
    await store.saveSettings({ workDir: wip, exportDir: done })
    return store
  }
  const store = await device('data')
  const [{ id }] = await store.list()
  await store.reorder(id, ['b.jpg', 'a.jpg'])
  await store.saveEdit(id, 'a.jpg', { ...NEUTRAL, crop: { x: 0, y: 0, w: 0.5, h: 1 } })
  return { wip, done, flat, id, store, device }
}
const files = async (dir: string) => (await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter(e => e.isFile())
  .map(e => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).filter(f => !f.startsWith('.photoprep')).sort()
const inWip = ['INTERNET/01.jpg', 'INTERNET/02.jpg', 'INTERNET/AGGELIA/01.jpg', 'INTERNET/AGGELIA/02.jpg', 'a.jpg', 'b.jpg', 'tour.mp4']
const inDone = ['01.jpg', '02.jpg', ...inWip.slice(0, 4), 'tour.mp4']

for (const bin of [true, false]) test(`χωρίς κωδικό μένει στο WIP, με κωδικό πάει στον DONE (${bin ? 'με' : 'χωρίς'} Κάδο)`, async t => {
  const { wip, done, flat, id, store, device } = await setup(t, bin)
  const original = await fs.readFile(path.join(flat, 'b.jpg'))
  assert.deepEqual(await store.saveAndExit(id, () => {}), { path: flat, waiting: true })
  assert.deepEqual(await files(flat), inWip)
  assert.deepEqual(await fs.readdir(done), [])
  for (const s of [store, await device('other')]) {
    const [a] = await s.list()
    assert.deepEqual([a.id, a.waiting, a.exported, a.ready], [id, true, undefined, undefined])
  }
  await store.saveAndExit(id, () => {}) // ξανά: αντικαθιστά τις δικές μας
  assert.deepEqual(await files(flat), inWip)

  await assert.rejects(store.moveCoded(id), /no property code/)
  await assert.rejects(store.moveCoded(id, '12'), /at least 3 digits/)
  const final = await fs.readFile(path.join(flat, 'INTERNET', '02.jpg'))
  const target = path.join(done, 'ALIMOS', 'SAMPLE 1 (1234-1235)')
  assert.equal((await store.moveCoded(id, '1234, 1235')).path, target)
  assert.deepEqual(await files(target), inDone)
  assert.deepEqual(await fs.readFile(path.join(target, '01.jpg')), original)
  assert.deepEqual(await fs.readFile(path.join(target, 'INTERNET', '02.jpg')), final, 'δεν ξαναφτιάχνονται')
  if (bin) assert.deepEqual(await fs.readdir(wip), [])
  const a = (await store.list()).find(a => a.id === id)!
  assert.deepEqual([!!a.exported, a.waiting, a.finished, a.edits?.['a.jpg'].crop?.w], [true, undefined, undefined, 0.5])

  // Διόρθωση σε κάτι που είναι ήδη στον DONE: επιστρέφει στον ίδιο φάκελο.
  if (!bin) return
  await store.reorder(id, ['a.jpg', 'b.jpg'])
  assert.equal((await store.saveAndExit(id, () => {})).path, target)
})

test('κωδικός με μετονομασία του φακέλου', async t => {
  const { done, flat, id, store } = await setup(t)
  await store.saveAndExit(id, () => {})
  await fs.rename(flat, flat + ' (1234)')
  const [a] = await store.list()
  assert.deepEqual([a.id, a.address, a.waiting], [id, 'SAMPLE 1 (1234)', true])
  assert.equal((await store.moveCoded(id)).path, path.join(done, 'ALIMOS', 'SAMPLE 1 (1234)'))
  assert.equal((await store.list()).length, 1)
})

test('αλλαγή μετά το τέλος το γυρίζει σε εξέλιξη', async t => {
  const { flat, id, store } = await setup(t)
  await store.saveAndExit(id, () => {})
  await store.saveEdit(id, 'a.jpg', NEUTRAL)
  await store.reorder(id, ['a.jpg', 'b.jpg'])
  const [a] = await store.list()
  assert.deepEqual([a.waiting, a.ready], [undefined, undefined], 'οι παλιές τελικές δεν περνάνε για έτοιμες')
  await assert.rejects(store.moveCoded(id, '1234'), /have changed/)
  await store.saveAndExit(id, () => {})
  assert.equal((await store.list())[0].waiting, true)
  await fs.copyFile(path.join(flat, 'a.jpg'), path.join(flat, 'c.jpg'))
  assert.equal((await store.list())[0].waiting, undefined, 'νέα φωτογραφία από τον Explorer')
})

test('παλιά διάταξη του WIP', async t => {
  const { wip, id, flat, store } = await setup(t)
  const old = path.join(wip, 'VOULA - SAMPLE 2 [abc]')
  await fs.mkdir(path.join(old, 'raw'), { recursive: true })
  await fs.copyFile(path.join(flat, 'a.jpg'), path.join(old, 'raw', 'a.jpg'))
  await fs.writeFile(path.join(old, 'apartment.json'), JSON.stringify(
    { id: 'abc', region: 'VOULA', address: 'SAMPLE 2', photos: ['a.jpg'], createdAt: '2026-01-01' }))
  await store.list()
  assert.equal((await store.saveAndExit('abc', () => {})).path, path.join(wip, 'VOULA', 'SAMPLE 2'))
  assert.deepEqual((await store.list()).map(a => [a.id, a.waiting]).sort(), [['abc', true], [id, undefined]].sort())
})
