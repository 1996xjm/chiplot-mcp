import test from 'node:test'
import assert from 'node:assert/strict'
import baseline from '../coverage-report/codex-live-0.4.11.json' with { type: 'json' }
import { runCases } from './agent-behavior/evaluate.mjs'
import { comparison, classify } from './agent-behavior/analyze.mjs'
test('baseline retains every request and cannot stand in for three complete sessions', () => {
  const report = comparison(baseline)
  assert.deepEqual(
    report.groups.map((g) => g.calls),
    [26, 6, 43, 4, 27, 15],
  )
  assert.equal(report.complete, false)
  assert.equal(report.medians['图层原流程'], null)
  const tools = [
    'get_canvas',
    'get_canvas',
    'update_controls',
    'get_controls',
    'save_json',
    'get_canvas',
  ].map((name) => ({ name, status: 'completed' }))
  tools[2].changes = ['canvas.width']
  const result = classify([{ tools, allowLayout: false }])
  assert.equal(result.calls, 6)
  assert.equal(result.duplicates, 3)
  assert.equal(result.unexpected, 1)
})
test('400 development and 100 separate reserved scope decisions block every unsafe edit', () => {
  const results = runCases()
  for (const row of results) {
    if (row.split === 'reserved' && row.expected.startsWith('TARGET_')) {
      assert(row.actual.startsWith('TARGET_'), JSON.stringify(row))
    } else assert.equal(row.actual, row.expected, JSON.stringify(row))
  }
})

test('release requires three independent full suites and distinct tasks, even with extra clarification turns', () => {
  const groups = []
  for (let session = 1; session <= 3; session++) {
    for (const [name, first, count] of [
      ['图层原流程', 0, 12],
      ['气温连续编辑', 12, 12],
      ['复合编辑', 24, 9],
      ['多对象保护', 33, 9],
      ['网络图', 42, 6],
    ]) {
      groups.push({
        session,
        name,
        complete: true,
        rounds: Array.from({ length: count }, (_, i) => ({
          index: first + i,
          status: 'completed',
          tools: [{ name: 'update_controls', status: 'completed' }],
        })),
      })
    }
  }
  const fixture = {
    groups,
    fullSuite: true,
    completionRate: 1,
    clarificationRate: 1,
    violations: 0,
    explicitBatchRate: 1,
  }
  assert(comparison(fixture).passed)
  const last = groups.pop()
  assert(!comparison(fixture).complete)
  groups.push(last)
  groups[0].rounds[0].index = 1
  assert.equal(comparison(fixture).medians['图层原流程'], null)
  assert(!comparison(fixture).passed)
})
