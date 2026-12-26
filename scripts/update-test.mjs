// Πραγματική ενημέρωση στα Windows: εγκαθιστά μια «παλιά» έκδοση, πατάει Update και περιμένει τη νέα του release/.
// Τρέχει μόνο στο GitHub, γιατί αντικαθιστά την εγκατεστημένη εφαρμογή.
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'

if (!process.env.CI || process.platform !== 'win32') throw new Error('Only for the Windows runner')
const { build, version } = JSON.parse(readFileSync('package.json', 'utf8'))
const PORT = 8099

const server = createServer((request, response) => {
  const file = path.join('release', path.basename(new URL(request.url, 'http://x').pathname))
  console.log(request.method, request.url, existsSync(file) ? 200 : 404)
  if (!existsSync(file)) { response.writeHead(404).end(); return }
  response.writeHead(200, { 'content-length': statSync(file).size })
  createReadStream(file).pipe(response)
}).listen(PORT, '127.0.0.1')

writeFileSync('old.json', JSON.stringify({ ...build, extraMetadata: { version: '0.0.1' }, directories: { output: 'release-old' },
  publish: { provider: 'generic', url: `http://127.0.0.1:${PORT}` } }))
execFileSync('npx electron-builder --win nsis --x64 --publish never --config old.json', { shell: true, stdio: 'inherit' })
execFileSync(path.resolve('release-old/RoomLight-Setup.exe'), ['/S'])

const programs = path.join(process.env.LOCALAPPDATA, 'Programs')
const exe = readdirSync(programs).map(d => path.join(programs, d, 'RoomLight.exe')).find(existsSync)
const installed = () => {
  try { return execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`]).toString().trim() }
  catch { return '' } // την ώρα της αντικατάστασης το αρχείο λείπει
}
const running = () => /RoomLight\.exe/.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq RoomLight.exe']).toString())
if (!installed().startsWith('0.0.1')) throw new Error(`Old version not installed: ${installed()}`)

const root = await mkdtemp(path.join(tmpdir(), 'roomlight-'))
const workDir = path.join(root, 'WIP'), exportDir = path.join(root, 'DONE'), data = path.join(root, 'user', 'data')
for (const dir of [workDir, exportDir, data]) await mkdir(dir, { recursive: true })
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ workDir, exportDir }))
const app = await _electron.launch({ executablePath: exe, args: [`--user-data-dir=${path.join(root, 'user')}`], timeout: 60_000 })
const win = await app.firstWindow({ timeout: 60_000 })
await win.getByText(`Version ${version} is available`).waitFor({ timeout: 60_000 })
await win.screenshot({ path: 'release/update.png' })
await win.getByRole('button', { name: 'Update now' }).click()

for (let i = 0; i < 90 && !(installed().startsWith(version) && running()); i++) await new Promise(r => setTimeout(r, 2000))
server.close(); server.closeAllConnections()
if (!installed().startsWith(version)) throw new Error(`Still at ${installed()}`)
if (!running()) throw new Error('The new version did not open by itself')
execFileSync('taskkill', ['/F', '/IM', 'RoomLight.exe'])
console.log(`OK updated 0.0.1 to ${installed()} and opened again`)
process.exit(0)
