import test from 'node:test'
import assert from 'node:assert/strict'
import { readDate, showDate } from '../src/shared/dates.ts'

test('ημερομηνίες με πρώτη τη μέρα', () => {
  assert.equal(showDate('2026-12-27'), '27/12/2026')
  assert.equal(showDate(''), '')
  for (const [text, iso] of [['27/12/2026', '2026-12-27'], ['5/1/2026', '2026-01-05'], [' 05.01.2026 ', '2026-01-05'], ['29/2/2028', '2028-02-29'], ['', '']])
    assert.equal(readDate(text), iso, text)
  for (const text of ['12/27/2026', '31/2/2026', '0/1/2026', '27/12/26', 'αύριο']) assert.equal(readDate(text), null, text)
})
