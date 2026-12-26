import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestRegions, canonicalRegion } from '../src/shared/match.ts'

const regions = ['Λαμία', 'Στυλίδα', 'Αγία Παρασκευή', 'Ρόδιτσα']

test('χωρίς τόνους και κεφαλαία', () => assert.deepEqual(suggestRegions('λαμι', regions), ['Λαμία']))
test('greeklish', () => {
  assert.deepEqual(suggestRegions('lam', regions), ['Λαμία'])
  assert.deepEqual(suggestRegions('stil', regions), ['Στυλίδα'])
  assert.deepEqual(suggestRegions('agia', regions), ['Αγία Παρασκευή'])
})
test('λέξη στη μέση', () => assert.deepEqual(suggestRegions('παρασ', regions), ['Αγία Παρασκευή']))
test('ίδια περιοχή με άλλη γραφή', () => {
  assert.equal(canonicalRegion(' ΛΑΜΙΑ ', regions), 'Λαμία')
  assert.equal(canonicalRegion('Νέα  Άμπλιανη', regions), 'Νέα Άμπλιανη')
})
