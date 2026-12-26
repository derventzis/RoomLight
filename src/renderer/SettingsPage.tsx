import { useEffect, useState } from 'react'
import { POSITIONS, placeWatermark, type Settings, type Watermark } from '../shared/settings.ts'
import { Slider } from './ui.tsx'

interface Props {
  settings: Settings
  sample: string | null // μικρογραφία για την προεπισκόπηση
  update: string | null
  onCheckUpdate(): void
  onUpdate(): void
  onChange(patch: Partial<Settings>): void
  onPickWorkDir(): void
  onPickExportDir(): void
  onPickLogo(): void
  onRemoveLogo(): void
}

const NAMES = ['Top left', 'Top', 'Top right', 'Left', 'Centre', 'Right', 'Bottom left', 'Bottom', 'Bottom right']
export const logoUrl = (rev: number) => `thumb://watermark-logo/logo?v=${rev}`

export function SettingsPage({ settings, sample, update, onCheckUpdate, onUpdate, onChange, onPickWorkDir, onPickExportDir, onPickLogo, onRemoveLogo }: Props) {
  const [version, setVersion] = useState('')
  useEffect(() => { window.api.version().then(setVersion, () => {}) }, [])
  const { watermark, logo } = settings
  const set = (patch: Partial<Watermark>) => onChange({ watermark: { ...watermark, ...patch } })
  // Οι διαστάσεις της μικρογραφίας. Τα ποσοστά ισχύουν ίδια σε κάθε μέγεθος.
  const box = logo && placeWatermark(480, 360, logo, watermark)

  return (
    <main className="settings">
      <section>
        <h2>Appearance</h2>
        <div className="segments">
          {([['system', 'Match system'], ['light', 'Light mode'], ['dark', 'Dark mode']] as const).map(([value, label]) => (
            <button key={value} aria-pressed={settings.theme === value} onClick={() => onChange({ theme: value })}>{label}</button>
          ))}
        </div>
      </section>

      <section>
        <h2>Folders</h2>
        <div className="folder">
          <div><h3>WIP: apartments in progress</h3>
            <p className="path">{settings.workDir ?? 'Not set'}</p>
            <p className="hint">Every new apartment is saved here. Use a folder that syncs with Drive.</p></div>
          <button aria-label="Choose WIP folder" onClick={onPickWorkDir}>{settings.workDir ? 'Change' : 'Choose folder'}</button>
        </div>
        <div className="folder">
          <div><h3>DONE: finished folders</h3>
            <p className="path">{settings.exportDir ?? 'Not set'}</p>
            <p className="hint">Save &amp; Export puts the apartment here.</p></div>
          <button aria-label="Choose DONE folder" onClick={onPickExportDir}>{settings.exportDir ? 'Change' : 'Choose folder'}</button>
        </div>
      </section>

      <section>
        <h2>Watermark</h2>
        <div className="row">
          <button onClick={onPickLogo}>{logo ? 'Change logo' : 'Upload logo'}</button>
          {logo && <button className="danger" onClick={onRemoveLogo}>Remove logo</button>}
          {!logo && <p className="hint">A PNG with a transparent background works best.</p>}
        </div>

        {logo && box && (
          <div className="watermark">
            <div className="preview">
              {sample ? <img className="sample" src={sample} alt="" /> : <div className="sample blank" />}
              <img className="mark" src={logoUrl(logo.rev)} alt="Watermark preview" style={{
                left: `${box.x / 4.8}%`, top: `${box.y / 3.6}%`, width: `${box.w / 4.8}%`, height: `${box.h / 3.6}%`,
                opacity: watermark.opacity / 100
              }} />
            </div>
            <div className="controls">
              <Slider label="Size" min={5} max={100} value={watermark.size} text={`${watermark.size}%`} onChange={size => set({ size })} />
              <Slider label="Opacity" min={0} max={100} value={watermark.opacity} text={`${watermark.opacity}%`} onChange={opacity => set({ opacity })} />
              <h3>Position</h3>
              <div className="positions">
                {POSITIONS.map((p, i) => (
                  <button key={p} aria-label={NAMES[i]} title={NAMES[i]} aria-pressed={watermark.position === p}
                    onClick={() => set({ position: p })} />
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      <section>
        <h2>Updates</h2>
        <div className="folder">
          <div><h3>RoomLight {version}</h3>
            <p className="hint">{update ? `Version ${update} is available.` : 'New versions are shown on the home screen.'}</p></div>
          {update ? <button className="primary" onClick={onUpdate}>Update now</button> : <button onClick={onCheckUpdate}>Check for updates</button>}
        </div>
      </section>
    </main>
  )
}
