import { Modal, isMac, shortcut } from './ui.tsx'

const GROUPS: [string, [string, string][]][] = [
  ['Everywhere', [['F1', 'Show this list']]],
  ['Home', [[shortcut('N'), 'New apartment'], [shortcut('F'), 'Search'], [shortcut(','), 'Settings']]],
  ['Apartment', [[`${shortcut('1')} to ${shortcut('3')}`, 'Switch stage'], [`${shortcut('')}click`, 'Select photos'],
    ['Shift+click', 'Select a range'], [shortcut('A'), 'Select all photos'], ['Esc', 'Clear the selection']]],
  ['Open photo', [['← →', 'Previous or next photo'], ['Esc', 'Back to all photos'], ['\\', 'Hold to see it before the changes'],
    [shortcut('Z'), 'Undo'], [isMac ? '⇧⌘Z' : 'Ctrl+Y', 'Redo'],
    [isMac ? '⇧⌘C' : 'Ctrl+Shift+C', 'Copy light'], [isMac ? '⇧⌘V' : 'Ctrl+Shift+V', 'Paste light'],
    ['Scroll', 'Zoom, or brush size with a brush'], ['Space', 'Zoom, or hold to move the photo']]],
  ['Blur with points', [['Enter', 'Close the shape'], ['Backspace', 'Remove the last point'], ['Esc', 'Cancel the shape']]]
]

export const Shortcuts = ({ onClose }: { onClose(): void }) => (
  <Modal label="Keyboard shortcuts" onClose={onClose}>
    <div className="dialog shortcuts">
      <h2>Keyboard shortcuts</h2>
      <div className="keys">
        {GROUPS.map(([title, rows]) => (
          <section key={title}>
            <h3>{title}</h3>
            <dl>{rows.map(([key, does]) => <div key={key}><dt>{key}</dt><dd>{does}</dd></div>)}</dl>
          </section>
        ))}
      </div>
      <div className="actions"><button autoFocus onClick={onClose}>Close</button></div>
    </div>
  </Modal>
)
