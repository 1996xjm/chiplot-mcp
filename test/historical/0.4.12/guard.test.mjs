import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './agent-behavior/fixture.mjs'
import { prepare } from '../schema/adapter.mjs'
import { measure } from './metrics.mjs'
test('nested, raw path, old page, layout and copy protections', () => {
  const { run, state, s } = fixture()
  const update = (...changes) => run('update_controls', { changes })
  const width = { path: ['canvas', 'Canvas scale', 'width'], value: 100 }
  assert.throws(() => update(width), { code: 'LAYOUT_INTENT_REQUIRED' })
  for (const intentText of ['不要改变画布大小', '调整图例字号', '加高画布', '只调宽柱子', '不要加宽画布'])
    assert.throws(() => update({ ...width, intentText }), { code: 'LAYOUT_INTENT_REQUIRED' })
  assert.throws(() => update({ id: 'bar.fill', value: 'blue' }, width), { code: 'EDIT_SCOPE_CONFLICT' })
  assert(!JSON.stringify(update({ ...width, intentText: '加宽画布' }).args).includes('加宽'))
  const op = (operation) => run('manage_layers', { action: 'apply', operations: [operation] })
  assert.throws(() => op({ op: 'delete', layerId: 'L2' }), { code: 'TARGET_SCOPE_REQUIRED' })
  assert.throws(
    () =>
      op({ op: 'update', scopeText: '第二条', changes: [{ path: ['legend', 'Position', 'x'], value: 1 }] }),
    { code: 'EDIT_SCOPE_CONFLICT' },
  )
  assert.throws(() => update({ id: 'layer.labels.size', op: 'copy', scopeText: '第二条', from: 'L1' }), {
    code: 'TARGET_SCOPE_REQUIRED',
  })
  assert.throws(
    () => update({ path: ['legend', 'Position', 'x'], target: 'L2', value: 1, intentText: '移动图例' }),
    { code: 'TARGET_SCOPE_REQUIRED' },
  )
  assert.equal(op({ op: 'hide', scopeText: '两条色带都' }).args.operations.length, 2)
  const query = (input) => prepare('get_controls', input, s, state).local
  const page = query({ queries: ['柱子颜色', '图例条目字号', '柱顶数字字号'], includeTargets: true })
  const item = JSON.parse(page.content[0].text).matches.find((m) => m.id === 'layer.legend.items.size')
  assert(item.requiresScope && item.targetCount === 2)
  assert(measure(page).tokens <= 400)
  assert.throws(() => query({ queries: ['a'], search: 'b' }))
  assert.throws(() => query({ queries: Array(9).fill('a') }))
  state.sharePreview = false
  assert.throws(() => query({ queries: ['图例'], includeTargets: true }))
  assert.throws(
    () => op({ op: 'delete', scopeText: '第一条' }),
    (e) => !e.scopeInfo,
  )
  state.scopeGuard = 0
  s.sync(state)
  assert.throws(() => op({ op: 'delete', layerId: 'L1' }), { code: 'OBJECT_SCOPE_UNSUPPORTED' })
})
