import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changesOf } from '../src/patch.js'

const fragment = (key, text) => ({ key, html: `<div data-key="${key}">${text}</div>` })

const shown = () => [fragment('panel', 'p'), fragment('age', '3 min'), fragment('legend', 'l')]

test('the same scene twice gives no change', () => {
  assert.deepEqual(changesOf(shown(), shown()), [])
})

test('one changed age gives one replace and nothing else', () => {
  const after = shown()
  after[1] = fragment('age', '4 min')
  assert.deepEqual(changesOf(shown(), after), [
    { type: 'replace', key: 'age', html: '<div data-key="age">4 min</div>' }
  ])
})

test('a new child gives one insert before the next fragment already shown', () => {
  const after = [...shown().slice(0, 2), fragment('child', 'c'), shown()[2]]
  assert.deepEqual(changesOf(shown(), after), [
    { type: 'insert', key: 'child', html: '<div data-key="child">c</div>', before: 'legend' }
  ])
})

test('a new fragment after everything shown is inserted at the end', () => {
  const after = [...shown(), fragment('notice', 'n')]
  assert.deepEqual(changesOf(shown(), after), [
    { type: 'insert', key: 'notice', html: '<div data-key="notice">n</div>', before: null }
  ])
})

test('two new fragments in a row both anchor to the same shown fragment', () => {
  const after = [shown()[0], fragment('one', '1'), fragment('two', '2'), ...shown().slice(1)]
  const changes = changesOf(shown(), after)
  assert.deepEqual(changes.map(change => [change.type, change.key, change.before]), [
    ['insert', 'one', 'age'],
    ['insert', 'two', 'age']
  ])
})

test('a gone child gives one remove', () => {
  const before = [...shown().slice(0, 2), fragment('child', 'c'), shown()[2]]
  assert.deepEqual(changesOf(before, shown()), [{ type: 'remove', key: 'child' }])
})

test('removals come first, then the replaces and inserts in the scene order', () => {
  const before = [fragment('a', '1'), fragment('b', '1'), fragment('c', '1')]
  const after = [fragment('a', '2'), fragment('d', '1'), fragment('c', '1')]
  assert.deepEqual(changesOf(before, after).map(change => [change.type, change.key]), [
    ['remove', 'b'],
    ['replace', 'a'],
    ['insert', 'd']
  ])
})
