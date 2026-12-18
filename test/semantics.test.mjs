import test from 'node:test'
import assert from 'node:assert/strict'
import { compile, search, resolve } from '../semantics/resolver.mjs'
import { Session, capabilities } from '../session/revisions.mjs'
import { prepare } from '../schema/adapter.mjs'
import manifest from '../registry/manifest.json' with { type: 'json' }
const id = () => crypto.randomUUID()
const state = {
  connected: true,
  connectionId: id(),
  chartType: 'barPlot',
  registryVersion: manifest.hashes.barPlot,
  revision: 1,
  versions: [1],
  sharePreview: true,
  stableReferences: 1,
  semanticControls: 1,
  relativeChanges: 1,
  compoundEdit: 1,
}
test('versioned session cannot replay relative edits or cross reconnects', () => {
  const session = new Session()
  session.sync(state)
  const base = session.base
  assert.equal(Buffer.from(base.slice(2), 'base64url').length, 16)
  session.sync(state)
  assert.equal(session.base, base)
  for (const op of ['add', 'multiply', 'reset', 'step', 'copy'])
    assert.throws(() =>
      prepare(
        'update_controls',
        { base, onConflict: 'retry_latest', changes: [{ op, id: 'bar.fill' }] },
        session,
        state,
      ),
    )
  session.sync({ ...state, connectionId: id() })
  assert.throws(() => session.stamp(base))
  for (let revision = 2; revision < 19; revision++)
    session.sync({ ...state, revision, versions: Array.from({ length: 12 }, (_, j) => revision - j) })
  assert.equal(session.versions.size, 12)
})
test('ambiguous or fuzzy terms can suggest but cannot write', () => {
  for (const term of ['字号', '边框', 'X轴', '柱子边框变蓝', '柱顶']) {
    assert(search('barPlot', term).length)
    assert.throws(() => resolve('barPlot', term))
  }
  const session = new Session()
  session.sync(state)
  for (const c of [
    { id: 'bar.fill', path: ['a', 'b', 'c'], value: 'blue' },
    { id: 'bar.fill', target: '', value: 'blue' },
    { id: 'axis.y.ticks.anchor', op: 'set' },
    { id: 'last', op: 'step' },
    { id: 'edge.width', value: 1 },
  ]) {
    assert.throws(() => compile('barPlot', [c], session))
  }
  assert.equal(resolve('barPlot', '纵坐标数字大小').id, 'axis.y.ticks.size')
})
test('capability intersection and stale web guards', () => {
  const s = new Session()
  const old = { ...state, registryVersion: 'old' }
  s.sync(old)
  assert(!capabilities(old).includes('semanticControls'))
  assert.throws(
    () => prepare('update_controls', { base: s.base, changes: [{ id: 'bar.fill', value: 'blue' }] }, s, old),
    { code: 'UNSUPPORTED_CAPABILITY' },
  )
  const network = {
    ...state,
    chartType: 'networkPlot',
    dataManagement: { version: 1 },
    layerManagement: true,
    registryVersion: manifest.hashes.networkPlot,
  }
  assert(!capabilities(network).includes('dataManagement'))
  assert(!capabilities(network).includes('layerManagement'))
})
test('reference continuity comes from draft identity even after reorder', () => {
  const s = new Session(),
    a = id(),
    b = id(),
    token = id(),
    other = id()
  const patch = (layers) => s.sync({ ...state, objectRefs: { layers } })
  patch([
    [a, token],
    [b, other],
  ])
  const newId = id()
  patch([
    [b, other],
    [newId, token],
  ])
  assert.equal(s.expand('L1', 'L'), newId)
  patch([[b, other]])
  assert.throws(() => s.expand('L1', 'L'))
  patch([
    [a, id()],
    [b, other],
  ])
  assert.equal(s.short(a), 'L3')
  s.last = { at: Date.now() - 600001, control: { id: 'node.size' } }
  assert(!s.recent())
  s.sync({ ...state, sharePreview: false })
  assert(!s.last && !s.active.size)
})

test('never open a qualified, unverified chart as ordinary bars', () => {
  for (const chartType of ['带误差棒的分组柱状图', 'heatmap.canvas', 'groupBarPlot'])
    assert.throws(() => prepare('open_canvas', { chartType }, new Session(), { connected: false }), {
      code: 'UNSUPPORTED_CAPABILITY',
    })
})
