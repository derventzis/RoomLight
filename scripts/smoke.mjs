// Ανοίγει την πακεταρισμένη εφαρμογή με ένα δοκιμαστικό διαμέρισμα και περιμένει τη μικρογραφία του.
// Έτσι φαίνεται ότι το πακέτο ξεκινάει και ότι το sharp μπήκε σωστά για το σύστημα.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import sharp from 'sharp'

const inApp = 'RoomLight.app/Contents/MacOS/RoomLight'
// Το SMOKE_APP δείχνει την εγκατεστημένη εφαρμογή αντί για το πακέτο.
const candidates = process.env.SMOKE_APP ? [process.env.SMOKE_APP] : process.platform === 'win32'
  ? ['release/win-unpacked/RoomLight.exe']
  : [`release/mac-arm64/${inApp}`, `release/mac/${inApp}`]
const executablePath = candidates.map(p => path.resolve(p)).find(existsSync)
if (!executablePath) throw new Error('No packaged app in release/')

const root = await mkdtemp(path.join(tmpdir(), 'roomlight-'))
const workDir = path.join(root, 'WIP')
const exportDir = path.join(root, 'DONE')
const street = path.join(workDir, 'TEST', 'STREET 1')
for (const dir of [street, exportDir, path.join(root, 'user', 'data')]) await mkdir(dir, { recursive: true })
await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#6aa' } }).jpeg().toFile(path.join(street, 'a.jpg'))
await writeFile(path.join(root, 'user', 'data', 'settings.json'), JSON.stringify({ workDir, exportDir }))

const app = await _electron.launch({ executablePath, args: [`--user-data-dir=${path.join(root, 'user')}`], timeout: 60_000 })
try {
  const win = await app.firstWindow({ timeout: 60_000 })
  try {
    await win.getByText('STREET 1').waitFor({ timeout: 30_000 })
    await win.waitForFunction(() => [...document.querySelectorAll('.home-tile img')].some(i => i.naturalWidth > 0), null, { timeout: 30_000 })
    console.log('OK', process.platform, process.arch, await win.title())
  } finally {
    await win.screenshot({ path: 'release/smoke.png' })
  }
} finally {
  await app.close()
}
