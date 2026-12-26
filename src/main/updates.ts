import { app, net, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { isNewer } from '../shared/version.ts'

const REPO = 'derventzis/RoomLight'
const DMG = 'RoomLight-arm64.dmg'
const mac = process.platform === 'darwin'

// Τίποτα δεν κατεβαίνει και δεν εγκαθίσταται πριν το ζητήσει ο χρήστης.
autoUpdater.autoDownload = false
autoUpdater.autoInstallOnAppQuit = false

// Το macOS δεν ενημερώνει μόνο του εφαρμογή χωρίς υπογραφή Apple: εκεί βρίσκουμε μόνο την έκδοση και ανοίγουμε το .dmg.
async function latestForMac() {
  const response = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' })
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  const release = await response.json() as { tag_name: string; assets: { name: string }[] }
  return release.assets.some(a => a.name === DMG) ? release.tag_name.replace(/^v/, '') : app.getVersion()
}

// Η νέα έκδοση, ή null αν αυτή είναι η τελευταία.
export async function checkUpdate(): Promise<string | null> {
  if (!app.isPackaged) return null
  try {
    const version = mac ? await latestForMac() : (await autoUpdater.checkForUpdates())?.updateInfo.version
    return version && isNewer(version, app.getVersion()) ? version : null
  } catch (e) {
    console.error(e)
    throw new Error('Could not check for a new version. Check your internet connection and try again.')
  }
}

// Στα Windows η εφαρμογή κλείνει, εγκαθίσταται και ξανανοίγει. Στο macOS ανοίγει η λήψη στον browser.
export async function installUpdate(progress: (text: string) => void, beforeQuit: () => Promise<void>): Promise<'manual' | 'restarting'> {
  const version = await checkUpdate()
  if (!version) throw new Error('This is already the latest version.')
  if (mac) {
    await shell.openExternal(`https://github.com/${REPO}/releases/download/v${version}/${DMG}`)
    return 'manual'
  }
  const mb = (bytes: number) => Math.round(bytes / 1e6)
  const onProgress = (p: { transferred: number; total: number }) => progress(`Downloading: ${mb(p.transferred)} of ${mb(p.total)} MB`)
  autoUpdater.on('download-progress', onProgress)
  try { await autoUpdater.downloadUpdate() }
  catch (e) {
    console.error(e)
    throw new Error('The new version could not be downloaded. Check your internet connection and try again.')
  } finally { autoUpdater.off('download-progress', onProgress) }
  progress('Installing. RoomLight will open again by itself.')
  await beforeQuit()
  autoUpdater.quitAndInstall(true, true)
  return 'restarting'
}
