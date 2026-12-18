import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './agent-behavior/fixture.mjs'
import { prepare } from '../schema/adapter.mjs'
import { measure } from './metrics.mjs'
test('nested, raw path, old page, layout and copy protections', () => {
  const { run, state, s } = fixture()
  const update = (...changes) => run('update_controls', { changes })
  const width = { path: ['canvas', 'Canvas scale', 'width'], value: 100 }
  assert.equal(update(width).args.changes.length,1)
  const op=operation=>run('manage_layers',{action:'apply',operations:[operation]})
  for(const key of ['scopeText','intentText','fromScopeText'])assert.throws(()=>update({...width,[key]:'old'}),{code:'SCHEMA_UPGRADE_REQUIRED'})
  assert.throws(()=>op({op:'update',layerId:'L2',changes:[{...width,intentText:''}]}),{code:'SCHEMA_UPGRADE_REQUIRED'})
  assert.throws(()=>op({op:'delete',select:{all:true}}))
  assert.throws(()=>update({path:['legend','Position','x'],value:10}),{code:'TARGET_AMBIGUOUS'})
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
  state.structuredTargets = 0
  s.sync(state)
  assert.throws(() => op({ op: 'delete', layerId: 'L1' }), { code: 'UNSUPPORTED_CAPABILITY' })
})
