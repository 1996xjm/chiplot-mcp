import test from 'node:test'
import assert from 'node:assert/strict'
import { select } from '../scope/resolver.mjs'
import { fixture } from './agent-behavior/fixture.mjs'
import { measure } from './metrics.mjs'

test('complete candidate set precedes refs, name, count, ordinal, exclusions', () => {
  const { edit, pairs, s } = fixture(['Treatment', 'Tissue', 'Location'])
  const ids = (scopeText) => edit({ scopeText }).args.changes.map((c) => s.short(c.layerId))
  assert.deepEqual(ids('第一条和第三条色带'), ['L1', 'L3'])
  assert.deepEqual(ids('所有图例'), ['L1', 'L2', 'L3'])
  assert.deepEqual(ids('所有可见图例'), ['L1', 'L2'])
  assert.deepEqual(ids('仅隐藏的图例'.slice(1)), ['L3'])
  assert.deepEqual(ids('除了 Tissue，其他图例都'), ['L1', 'L3'])
  assert.deepEqual(ids('除了 Treatment 和 Tissue 之外都隐藏'), ['L3'])
  assert.deepEqual(ids('all except Location'), ['L1', 'L2'])
  assert.deepEqual(ids('第二个图例'), ['L2'])
  assert.deepEqual(ids('只改第一条，不要改第二条'), ['L1'])
  assert.deepEqual(ids('Treatment 的图例'), ['L1'])
  assert.equal(edit({ scopeText: 'the second legend' }).args.changes[0].layerId, pairs[1][0])
  for (const [c, code] of [
    [{ targets: ['L1', 'L2'] }, 'TARGET_SCOPE_REQUIRED'],
    [{ scopeText: '图例里各行文字' }, 'TARGET_AMBIGUOUS'],
    [{ scopeText: '两条色带都' }, 'TARGET_COUNT_MISMATCH'],
    [{ scopeText: '所有', target: 'L1' }, 'TARGET_SCOPE_CONFLICT'],
    [{ scopeText: '第二组', target: 'L1' }, 'TARGET_SCOPE_CONFLICT'],
    [{ scopeText: 'X'.repeat(161) }, 'TARGET_SCOPE_CONFLICT'],
  ])
    assert.throws(() => edit(c), { code })
})
test('names on later pages are never silently ignored', () => {
  const { edit } = fixture(['A', 'B', 'C', 'D', 'E', 'A'])
  assert.throws(
    () => edit({ scopeText: 'A 图例' }),
    (e) =>
      e.code === 'TARGET_AMBIGUOUS' &&
      e.scopeInfo.total === 6 &&
      e.scopeInfo.candidates.length === 5 &&
      measure(e.scopeInfo).tokens < 250,
  )
  assert.throws(() => select([], undefined), { code: 'TARGET_NOT_FOUND' })
})
test('legend visibility incorporates parent visibility separately', () => {
  const { s } = fixture(['A', 'B', 'C', 'D'])
  assert.deepEqual(select(s.objects.legend, 'all visible legends', { kind: 'legend' }), ['L1', 'L2'])
  assert.deepEqual(select(s.objects.layer, '所有可见色带'), ['L1', 'L2', 'L4'])
})
