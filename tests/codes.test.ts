import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cleanCode, countCodes, hasCode, withCode } from '../src/shared/codes.ts'
import { countAll } from '../src/main/codes.ts'

for (const [name, expected] of [
  ['Ερμού 10', 0],
  ['Ερμού 10 (1234)', 1],
  ['Ερμού 10 (1234-1235-1236)', 3],
  ['Ερμού 10 (1234-)', 1],
  ['Ερμού 10 (-1234)', 1],
  ['Ερμού 10 (1234--1235)', 2],
  ['Ερμού 10 (1234 - 1235)', 2],
  ['Ερμού 10 ()', 0],
  ['Ερμού 10 (-)', 0],
  ['Ερμού 10 (1230-1235)', 2], // διαχωριστικό, όχι εύρος
  ['Ερμού 10 (1234) (5-6-7)', 1], // μόνο η πρώτη παρένθεση
  ['Ερμού 10 (1234', 0]
] as const) test(`κωδικοί: ${name} → ${expected}`, () => assert.equal(countCodes(name), expected))

test('μετράει όλους τους υποφακέλους, όχι τον κεντρικό ούτε αρχεία', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'codes-'))
  t.after(() => fs.rm(base, { recursive: true, force: true }))
  const root = path.join(base, 'Κεντρικός (1-2-3)')
  for (const dir of ['Κέντρο/Ερμού 10 (1234-1235)/INTERNET', 'Κέντρο/Ερμού 2 (1234)', 'Κέντρο/Αθηνάς 5', 'Βόρεια (9)/α/β/γ (7 - 8)'])
    await fs.mkdir(path.join(root, dir), { recursive: true })
  await fs.writeFile(path.join(root, 'Κέντρο', 'φωτογραφία (55).jpg'), '')
  // Σύνδεσμος πίσω στον κεντρικό: μετράει μόνο το όνομά του.
  await fs.symlink(root, path.join(root, 'Βόρεια (9)', 'πίσω (77)'), 'junction')

  assert.deepEqual(await countAll(root), {
    root, total: 7, unread: [],
    folders: [
      { path: 'Βόρεια (9)', count: 1 }, { path: 'Βόρεια (9)/α/β/γ (7 - 8)', count: 2 }, { path: 'Βόρεια (9)/πίσω (77)', count: 1 },
      { path: 'Κέντρο/Ερμού 2 (1234)', count: 1 }, { path: 'Κέντρο/Ερμού 10 (1234-1235)', count: 2 }
    ]
  })
  await assert.rejects(countAll(path.join(base, 'λείπει')), /could not be read/)
})

test('κωδικός που στέλνει ένα τελειωμένο στον DONE', () => {
  for (const name of ['Ερμού 10 (1234)', 'Ερμού 10 (1234-1235)', 'Ερμού 10 (-1234)', 'Ερμού 10 (A1234)']) assert.ok(hasCode(name), name)
  for (const name of ['Ερμού 10', 'Ερμού 1000', 'Ερμού 10 (2)', 'Ερμού 10 ()', 'Ερμού 10 (2ος όροφος)', 'Ερμού 10 (1234']) assert.ok(!hasCode(name), name)
  assert.equal(cleanCode(' 1234, 1235 '), '1234-1235')
  assert.equal(cleanCode('(1234-1235)'), '1234-1235')
  for (const text of ['', '-', '12', '1234 αύριο']) assert.equal(cleanCode(text), null, text)
  assert.equal(withCode('Ερμού 10', '1234'), 'Ερμού 10 (1234)')
  assert.equal(withCode('Ερμού 10 (2)', '1234'), 'Ερμού 10 (1234)')
  assert.equal(withCode('Ερμού 10 (ισόγειο)', '1234'), 'Ερμού 10 (1234) (ισόγειο)')
})
