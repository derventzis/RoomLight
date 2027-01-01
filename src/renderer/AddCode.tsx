import { useState } from 'react'
import type { Apartment } from '../shared/types.ts'
import { cleanCode, withCode } from '../shared/codes.ts'
import { Modal } from './ui.tsx'

// Ο κωδικός ακινήτου ενός τελειωμένου. Μπαίνει στο όνομα του φακέλου, και τότε το διαμέρισμα πάει στον DONE.
export function AddCode({ apartment, onClose, onAdd }: { apartment: Apartment; onClose(): void; onAdd(code: string): void }) {
  const [text, setText] = useState('')
  const code = cleanCode(text)
  return (
    <Modal label="Add property code" onClose={onClose}>
      <form className="dialog" onSubmit={e => { e.preventDefault(); if (code) onAdd(code) }}>
        <h2>Add property code</h2>
        <label className="field">Code for {apartment.address}, {apartment.region}
          <input autoFocus value={text} autoComplete="off" placeholder="1234 or 1234-1235" onChange={e => setText(e.target.value)} />
        </label>
        <p className="hint">{code ? `Folder in DONE: ${withCode(apartment.address, code)}`
          : text.trim() ? 'Each code needs at least 3 digits.' : 'The apartment moves to DONE with the code in its folder name.'}</p>
        <div className="actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!code}>Move to DONE</button>
        </div>
      </form>
    </Modal>
  )
}
