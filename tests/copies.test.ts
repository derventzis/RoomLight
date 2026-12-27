import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { copyBox, nextNumber } from '../src/shared/copies.ts'
import { makeCopies } from '../src/main/copies.ts'

test('κάθε γύρος κόβει το αποτέλεσμα του προηγούμενου', () => {
  assert.deepEqual(copyBox(1000, 800, 10, 1), { left: 50, top: 40, width: 900, height: 720 })
  assert.deepEqual(copyBox(1000, 800, 10, 2), { left: 95, top: 76, width: 810, height: 648 })
  assert.ok(copyBox(10, 10, 50, 99).width >= 1)
})

test('η αρίθμηση συνεχίζει από τον μεγαλύτερο αριθμό', () => {
  assert.equal(nextNumber([]), 1)
  assert.equal(nextNumber(['01.jpg', '12_exported.jpg', '7', '2024-05-01.jpg', '99 σαλόνι.jpg', 'a15.jpg']), 13)
})

test('συμπληρώνει τον φάκελο χωρίς να πειράξει ό,τι υπάρχει', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'copies-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const make = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#808080' } })
  const files = ['01.jpg', '02.jpg', '10.png'].map(n => path.join(dir, n))
  await make(1000, 800).jpeg().toFile(files[0])
  await make(1000, 800).withMetadata({ orientation: 6 }).jpeg().toFile(files[1]) // όρθια από κινητό
  await make(500, 400).png().toFile(files[2])
  const before = await Promise.all(files.map(f => fs.readFile(f)))

  const steps: string[] = []
  const made = await makeCopies([files[2], files[0], files[1]], 8, 10, s => steps.push(s))
  assert.deepEqual(made.map(f => path.basename(f)), [11, 12, 13, 14, 15].map(n => `${n}_exported.jpg`))
  const sizes = await Promise.all(made.map(async f => { const m = await sharp(f).metadata(); return [m.width, m.height] }))
  assert.deepEqual(sizes, [[900, 720], [720, 900], [450, 360], [810, 648], [648, 810]])
  assert.equal(steps.at(-1), 'Photo 5 of 5')
  assert.equal((await fs.readdir(dir)).length, 8)
  for (const [i, f] of files.entries()) assert.deepEqual(await fs.readFile(f), before[i])

  // Λάθος είσοδος: δεν γράφεται τίποτα.
  const broken = path.join(dir, 'broken.jpg')
  await fs.writeFile(broken, 'x')
  await assert.rejects(makeCopies([files[0], broken], 9, 1, () => {}), /broken\.jpg/)
  await assert.rejects(makeCopies(files, 3, 1, () => {}), /total/)
  await assert.rejects(makeCopies([files[0], path.join(dir, 'x', '1.jpg')], 9, 1, () => {}), /one folder/)
  assert.equal((await fs.readdir(dir)).length, 9)
})
