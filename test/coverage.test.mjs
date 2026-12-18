import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { leaves, featureId } from './coverage/inventory/controls.mjs'
import { scanActions, scanTypes, templateEvents } from './coverage/inventory/actions.mjs'
import { bind, mark } from './coverage/mapping/features.mjs'
import { controls } from './coverage/discovery/controls.mjs'
import { checkValue, unchanged, alternative } from './coverage/verification/parameters.mjs'
import { expectFill } from './coverage/renderers/svg.mjs'
import { privateResult } from './coverage/verification/scenarios.mjs'
import {
  snapshot,
  compare,
  compareInventory,
  finalize,
  exitCode,
  candidate,
  accept,
  rates,
} from './coverage/reporting/regression.mjs'
import { clean, gaps } from './coverage/reporting/report.mjs'

const entry = { key: 'fixture.svg', chartType: 'fixture', renderer: 'svg', coverageLevel: 'full' }
const make = () => ({
  entry,
  features: [],
  checks: [],
  tools: ['update_controls'],
  issues: [],
  errors: [],
  images: [],
  agentOnly: [],
})
const native = ['width', 'height'].map((k) => ({
  path: ['canvas', 'Canvas scale', k],
  type: 'seq',
  min: 1,
  max: 100,
  value: 20,
}))
const agent = native.map((f) => ({ ...f, type: 'number' }))
function fixture(ns = native, as = agent) {
  const r = make()
  bind(r, ns, as)
  return r
}
const original = snapshot(fixture())

test('new field, path drift with equal counts and changed limits cannot disappear', () => {
  for (const input of [
    [...native, { ...native[0], path: ['canvas', 'other', 'depth'] }],
    [native[0], { ...native[1], path: ['canvas', 'Canvas scale', 'length'] }],
    [native[0], { ...native[1], max: 200 }],
    [native[0], { ...native[1], type: 'future-widget' }],
  ])
    assert(compare(original, snapshot(fixture(input))).issues.length)
  assert.equal(fixture([{ ...native[0], type: 'unknown' }]).features[0].support, 'unclassified')
})
test('partial and complete MCP group omissions, approved gap persists without inflating support', () => {
  for (const offered of [agent.slice(1), []]) {
    const r = fixture(native, offered)
    const current = snapshot(r)
    assert(compare(original, current).issues.length)
    assert.deepEqual(compare(current, current).issues, [])
    assert.deepEqual(rates(r).supported, { passed: offered.length, total: 2 })
    assert.equal(gaps([Object.assign(r, { rates: rates(r) })]).length, 2 - offered.length)
  }
})
test('unsupported native actions and layer types enter the report even when absent from MCP', async () => {
  const r = make()
  await scanActions(
    {},
    r,
    {},
    [
      { path: ['data', 'new', 'load'], type: 'file' },
      { path: ['data', 'new', 'reset'], type: 'button', event: 'newAction' },
    ],
    'x',
  )
  scanTypes(r, ['new native layer'], [])
  assert.equal(r.features.filter((f) => f.support === 'unclassified').length, 3)
  assert.equal(templateEvents('<button @click.stop="run()">')[0].handler, 'run')
})
test('no-op writes, unrelated mutations and stale pixels fail independently', () => {
  assert.throws(() => checkValue(25, 20, 25))
  assert.throws(() => checkValue(25, 25, 20))
  assert.throws(() => unchanged(native, [native[0], { ...native[1], value: 4 }], [native[0].path], () => false))
  assert.throws(() => expectFill([{ visible: true, fill: 'red' }], 'blue'))
  assert.throws(() => expectFill([], 'red'))
  assert.equal(alternative({ type: 'number', path: ['a', 'b', 'c'], value: 100, max: 100 }), 99)
})
test('dynamic instances have one denominator and preserve individual failures', () => {
  const names = ['A', 'B'].map((k) => ({ path: ['bar', 'Bar color', k], type: 'color' }))
  const r = fixture(names, names)
  assert.equal(r.features.length, 1)
  assert.equal(r.features[0].variants.base.instances, 2)
  mark(r.features[0], 'write', 'failed', {})
  mark(r.features[0], 'write', 'passed', {})
  assert.equal(rates(r).parameters.passed, 0)
  assert.equal(featureId('main', ['bar', 'Orientation', 'type']), 'main.bar.orientation')
})
test('pagination cannot silently lose the tail or read across versions', async () => {
  const meta = { revision: 1, connectionId: 'fixture' }
  for (const partial of [
    { total: 3 },
    { total: 2, revision: 2 },
    { total: 3, nextOffset: 0 },
    { total: 2, controls: [agent[0], agent[0]] },
  ]) {
    await assert.rejects(controls({ meta, get: async () => ({ ...meta, controls: agent, ...partial }) }))
  }
})
test('entry additions, missing pages and partial scans are not passing runs', () => {
  assert(compareInventory([entry], []).length)
  assert(compareInventory([], [entry]).length)
  const r = fixture()
  finalize(r, {}, original)
  assert.equal(r.result, 'incomplete')
  assert.equal(exitCode(r.errors, r.issues), 2)
  assert.equal(exitCode([], ['error']), 1)
  assert.equal(exitCode([], []), 0)
  assert.throws(() => leaves({ figure: { tab: { group: { k: { type: 'seq' } } } }, list: [] }))
})
test('private data is forbidden in responses and local paths and credentials are removed from reports', () => {
  for (const sensitive of [
    { previewPath: 'foo' },
    { mimeType: 'image/png' },
    { tables: [{ tableId: 1 }] },
    { column: 'Sample' },
  ])
    assert.throws(() => privateResult(sensitive))
  assert.doesNotMatch(
    clean(
      'https://chiplot.online/bar_plot.html#chiplot=secret /Users/test/file 12345678-1234-1234-1234-123456789abc',
    ),
    /secret|Users|12345678/,
  )
})
test('blocked, failed and unreviewed runs cannot overwrite a baseline', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'coverage-candidate-'))
  try {
    await assert.rejects(candidate(dir, {}, [make()], ['timeout'], []))
    await assert.rejects(
      candidate(dir, {}, [{ ...make(), complete: true }], [], ['fixture.svg 验证失败 random']),
    )
    await assert.rejects(accept(dir, 'invalid'))
  } finally {
    await rm(dir, { force: true, recursive: true })
  }
})
