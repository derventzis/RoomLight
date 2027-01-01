import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api } from '../shared/types.ts'

const call = (channel: string) => (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

contextBridge.exposeInMainWorld('api', {
  version: call('version'),
  checkUpdate: call('checkUpdate'),
  installUpdate: call('installUpdate'),
  list: call('list'),
  pickPhotos: call('pickPhotos'),
  makeCopies: call('makeCopies'),
  showResult: call('showResult'),
  pickZip: call('pickZip'),
  makeZip: call('makeZip'),
  countCodes: call('countCodes'),
  create: call('create'),
  addPhotos: call('addPhotos'),
  dropped: (file: File) => ipcRenderer.invoke('dropped', webUtils.getPathForFile(file)),
  openFolder: call('openFolder'),
  remove: call('remove'),
  preview: call('preview'),
  saveEdit: call('saveEdit'),
  settings: call('settings'),
  saveSettings: call('saveSettings'),
  pickExportDir: call('pickExportDir'),
  pickLogo: call('pickLogo'),
  removeLogo: call('removeLogo'),
  removePhoto: call('removePhoto'),
  auto: call('auto'),
  saveAndExit: call('saveAndExit'),
  moveReady: call('moveReady'),
  moveAllReady: call('moveAllReady'),
  addCode: call('addCode'),
  moveCoded: call('moveCoded'),
  pickWorkDir: call('pickWorkDir'),
  onProgress: (listener: (text: string) => void) => {
    const handler = (_e: unknown, text: string) => listener(text)
    ipcRenderer.on('progress', handler)
    return () => { ipcRenderer.removeListener('progress', handler) }
  },
  reorder: call('reorder'),
  setListing: call('setListing'),
  autoStraighten: call('autoStraighten')
} as Api)
