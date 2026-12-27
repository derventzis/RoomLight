import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeZip } from '../src/main/zip.ts'
import { zipName } from '../src/shared/codes.ts'

test('προτεινόμενο όνομα ZIP', () => {
  assert.equal(zipName('2026-12-01', '2026-12-27'), 'FOTOGRAFIES - DONE - 01.12.2026 - 27.12.2026')
  assert.equal(zipName('', '2026-12-27'), 'FOTOGRAFIES - DONE - 27.12.2026')
})

test('το ZIP έχει ολόκληρους τους φακέλους με κωδικό, μία φορά, με τα ίδια περιεχόμενα', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'zip-'))
  t.after(() => fs.rm(base, { recursive: true, force: true }))
  const root = path.join(base, 'DONE')
  const put = async (name: string, body: string | Buffer) => {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await fs.writeFile(path.join(root, name), body)
  }
  const photo = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7919) % 251))
  await put('Κέντρο/Ερμού 10 (1234)/01.jpg', photo)
  await put('Κέντρο/Ερμού 10 (1234)/INTERNET/AGGELIA/01.jpg', 'α')
  await put('Κέντρο/Ερμού 10 (1234)/μέσα (5)/x.jpg', 'x')
  await put('Κέντρο/Ερμού 10 (1234)/.DS_Store', '')
  await put('Κέντρο/Αθηνάς 5/01.jpg', 'εκτός')
  await fs.mkdir(path.join(root, 'Κέντρο/Άδειος (7)'))

  const target = path.join(root, 'Κέντρο/Ερμού 10 (1234)', 'όλα.zip') // ακόμη και μέσα στον ίδιο φάκελο
  const steps: string[] = []
  const count = await makeZip(root, ['Κέντρο/Άδειος (7)', 'Κέντρο/Ερμού 10 (1234)', 'Κέντρο/Ερμού 10 (1234)/μέσα (5)'], target, s => steps.push(s))
  assert.equal(count, 3)
  assert.match(steps[0], /^\d+ of 1 MB$/)

  // Ανεξάρτητος έλεγχος από τη βιβλιοθήκη που το έγραψε: .NET στα Windows, tar στο macOS.
  // Όχι tar στα Windows: σε αγγλικό σύστημα δεν διαβάζει ελληνικά ονόματα.
  if (process.platform === 'linux') return
  const out = path.join(base, 'out')
  await fs.mkdir(out)
  await fs.copyFile(target, path.join(base, 'a.zip'))
  if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference = 'Stop'; [void][Reflection.Assembly]::LoadWithPartialName('System.IO.Compression.FileSystem'); [IO.Compression.ZipFile]::ExtractToDirectory($env:ZIP_IN, $env:ZIP_OUT)"
  ], { env: { ...process.env, ZIP_IN: path.join(base, 'a.zip'), ZIP_OUT: out } })
  else execFileSync('tar', ['-xf', 'a.zip', '-C', 'out'], { cwd: base })
  const found = (await fs.readdir(out, { recursive: true, withFileTypes: true })).filter(e => e.isFile())
    .map(e => path.relative(out, path.join(e.parentPath, e.name)).replaceAll('\\', '/').normalize('NFC')).sort()
  assert.deepEqual(found, ['Κέντρο/Ερμού 10 (1234)/01.jpg', 'Κέντρο/Ερμού 10 (1234)/INTERNET/AGGELIA/01.jpg', 'Κέντρο/Ερμού 10 (1234)/μέσα (5)/x.jpg'])
  assert.deepEqual(await fs.readFile(path.join(out, 'Κέντρο/Ερμού 10 (1234)/01.jpg')), photo)
  assert.ok((await fs.stat(path.join(out, 'Κέντρο/Άδειος (7)'))).isDirectory())
})

test('αν λείπει φάκελος, δεν μένει μισό ZIP', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'zip-'))
  t.after(() => fs.rm(base, { recursive: true, force: true }))
  await assert.rejects(makeZip(base, ['λείπει (1)'], path.join(base, 'a.zip'), () => {}))
  assert.deepEqual(await fs.readdir(base), [])
})
