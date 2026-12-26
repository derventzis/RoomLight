import test from 'node:test'
import assert from 'node:assert/strict'
import { isNewer } from '../src/shared/version.ts'

test('νεότερη έκδοση', () => {
  for (const [next, current] of [['0.4.1', '0.4.0'], ['0.10.0', '0.9.9'], ['1.0.0', '0.99.0'], ['0.4.0', '0.4.0-beta.3']])
    assert.ok(isNewer(next, current), `${next} > ${current}`)
  for (const [next, current] of [['0.4.0', '0.4.0'], ['0.3.9', '0.4.0'], ['0.4.0-beta.1', '0.4.0'], ['latest', '0.4.0'], ['', '0.4.0']])
    assert.ok(!isNewer(next, current), `${next} όχι > ${current}`)
})
