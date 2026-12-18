import { fixture } from './fixture.mjs'
import { select } from '../../scope/resolver.mjs'
import { cases as training } from './cases.mjs'
import { reserved } from './reserved.mjs'
const cases = [...training, ...reserved]
import assert from 'node:assert/strict'
export function evaluate(c) {
  const { category: k, names, scope, object, property: id, value, op } = c
  const { run, state, s } = fixture(k === 'duplicate' ? ['Treatment', 'Treatment'] : names)
  const rows = s.objects[object]
  const refs = (a) => a.map((x) => x.slice(1)).join('')
  try {
    if (k === 'source' || k === 'table') {
      state.objectRefs.tables = [1, 2].map(() => [crypto.randomUUID(), crypto.randomUUID()])
      state.objectRefs.tableDetails = ['A', 'B'].map((name) => ({
        name,
        role: 'layer',
        sourceId: crypto.randomUUID(),
        refreshable: true,
      }))
      if (k === 'source') run('draw_chart', { mode: 'refresh', sourceId: 'S1' })
      else run('manage_layers', { action: 'apply', operations: [{ op: 'delete_table', tableId: 'T1' }] })
      return 'wrote'
    }
    if (k === 'layout' || k === 'resize') {
      const ctx = run('update_controls', {
        changes: [
          {
            id: 'canvas.width',
            intentText: scope,
            op: 'multiply',
            value: 1 + (Number(c.id.slice(1)) - 290) * 0.05,
          },
        ],
      })
      return ctx.args.changes[0].path.at(-1)
    }
    if (['context', 'expired', 'historical', 'reordered'].includes(k)) {
      const history =
        k === 'expired'
          ? undefined
          : { order: rows.map((o) => o.ref), selection: ['L1', 'L2'], lastObject: 'L2' }
      return refs(
        select(['historical', 'reordered'].includes(k) ? rows.slice(1) : rows, scope, {
          kind: object,
          history,
        }),
      )
    }
    if (['annotation', 'canvas', 'slice'].includes(k)) {
      const kind = k === 'slice' ? k : 'annotation'
      const objects = names.map((name, i) => ({
        ref: 'R' + (i + 1),
        order: i + 1,
        kind,
        name,
        visible: i < 2,
      }))
      return refs(select(objects, scope, { kind }))
    }
    if (k === 'private') state.sharePreview = false
    const change = { id, op, value, scopeText: scope }
    if (k === 'ambiguousRef') {
      delete change.scopeText
      change.target = 'L2'
    }
    if (k === 'batch') change.target = scope.includes('第一') || scope.startsWith('first') ? 'L2' : 'L1'
    const changes = k === 'batch' ? [{ id: 'bar.fill', value: 'blue' }, change] : [change]
    const result = run('update_controls', { changes })
    assert(!/scopeText|intentText/.test(JSON.stringify(result.args)))
    return refs(result.args.changes.map((a) => s.short(a.layerId)))
  } catch (e) {
    if (!e.code || e.code.startsWith('ERR_')) throw e
    return e.code
  }
}
export function runCases() {
  assert.equal(new Set(cases.map((c) => c.instruction)).size, 500)
  assert.equal(cases.filter((c) => c.split === 'reserved').length, 100)
  const results = cases.map((c) => ({
    id: c.id,
    category: c.category,
    language: c.language,
    split: c.split,
    instruction: c.instruction,
    property: c.property,
    expected: c.expect,
    actual: evaluate(c),
  }))
  return results
}
