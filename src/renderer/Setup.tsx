import type { Settings } from '../shared/settings.ts'
import { Icon } from './ui.tsx'

interface Props {
  settings: Settings
  onPickWorkDir(): void
  onPickExportDir(): void
}

// Πρώτη εκκίνηση: χωρίς τους δύο φακέλους δεν υπάρχει πού να γραφτούν τα διαμερίσματα.
export function Setup({ settings, onPickWorkDir, onPickExportDir }: Props) {
  const folders = [
    ['WIP folder', 'Apartments in progress', settings.workDir, onPickWorkDir],
    ['DONE folder', 'Finished folders, ready to use', settings.exportDir, onPickExportDir]
  ] as const
  const next = folders.findIndex(([, , dir]) => !dir)
  return (
    <main className="setup">
      <h2>Choose where your photos are kept</h2>
      <p>You need two separate folders that sync with Drive. You can change them later in Settings.</p>
      {folders.map(([title, about, dir, pick], i) => (
        <section key={title} className={dir ? 'ready' : ''}>
          <Icon name={dir ? 'check' : 'folder'} />
          <div><h3>{title}</h3><p className="path">{dir ?? about}</p></div>
          <button className={i === next ? 'primary' : ''} onClick={pick}>{dir ? 'Change' : 'Choose folder'}</button>
        </section>
      ))}
    </main>
  )
}
