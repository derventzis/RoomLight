import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isReorder, move, photoNumber, toggle } from '../src/shared/order.ts'

test('μετακίνηση μπροστά και πίσω', () => {
  assert.deepEqual(move(['a', 'b', 'c', 'd'], 3, 0), ['d', 'a', 'b', 'c'])
  assert.deepEqual(move(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd'])
})
test('αρίθμηση 01, 02 και τριψήφια όταν χρειάζεται', () => {
  assert.equal(photoNumber(0, 8), '01')
  assert.equal(photoNumber(11, 12), '12')
  assert.equal(photoNumber(0, 120), '001')
})
test('η νέα σειρά δεν χάνει ούτε διπλασιάζει φωτογραφίες', () => {
  assert.ok(isReorder(['a', 'b'], ['b', 'a']))
  assert.ok(!isReorder(['a', 'b'], ['a', 'a']))
  assert.ok(!isReorder(['a', 'b'], ['a']))
  assert.ok(!isReorder(['a', 'b'], ['a', 'c']))
})
test('τσεκάρισμα και ξετσεκάρισμα χωρίς διπλές εγγραφές', () => {
  assert.deepEqual(toggle(undefined, 'a', true), ['a'])
  assert.deepEqual(toggle(['a'], 'a', true), ['a'])
  assert.deepEqual(toggle(['a', 'b'], 'a', false), ['b'])
})
