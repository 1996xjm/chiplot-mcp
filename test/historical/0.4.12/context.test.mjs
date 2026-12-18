import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './agent-behavior/fixture.mjs'
import { remember, history, context } from '../session/context.mjs'
import { select } from '../scope/resolver.mjs'
test('clarification binds operation, version, full order and visibility for five minutes', () => {
  for (const mode of ['valid', 'expired', 'changed', 'revision', 'private', 'unrelated']) {
    const { edit, state, s } = fixture()
    assert.throws(() => edit({}), { code: 'TARGET_AMBIGUOUS' })
    const clarificationId = s.pending.id
    const c = { scopeText: '第二个' }
    if (mode === 'expired') s.pending.until = 1
    if (mode === 'unrelated') c.id = 'layer.labels.size'
    if (mode === 'revision') state.revision++
    if (mode === 'changed') state.objectRefs.details[0].legend = false
    if (mode === 'private') state.sharePreview = false
    if (mode === 'valid') assert.equal(edit(c, { clarificationId }).args.changes.length, 1)
    else assert.throws(() => edit(c, { clarificationId }), { code: 'CLARIFICATION_EXPIRED' })
  }
})
test('historical ordinal follows identity, never current position', () => {
  const { s, edit, state } = fixture(['A', 'B', 'C'])
  const ctx = edit({ scopeText: '第二条' })
  remember(s, ctx, ctx.args.changes)
  const rows = s.objects.layer.slice(1)
  assert.deepEqual(select(rows, '刚才的第二条色带', { history: history(s)[0] }), ['L2'])
  assert.deepEqual(select(rows, '第二条色带'), ['L3'])
  assert.deepEqual(context(s).lastSelection, ['L2'])
  assert.throws(() => select(rows, '刚才的第一条色带', { history: history(s)[0] }), {
    code: 'TARGET_CONTEXT_EXPIRED',
  })
  assert.equal(history(s, Date.now() + 600000).length, 0)
  s.sync({ ...state, sharePreview: false })
  assert.deepEqual(history(s), [])
  s.sync({ connected: false })
  assert.equal(s.active.size, 0)
  assert(!s.objects)
})
