import { parseArgs } from 'node:util'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { runCases } from '../agent-behavior/evaluate.mjs'
import { reserved } from './holdout.mjs'
import { cases } from './fixtures.mjs'
import { dictionary, resolve, search } from '../../semantics/resolver.mjs'
import { directoryIndex } from '../../charts.mjs'
import { nativeDirectory } from '../../registry/directory.mjs'
import approved from './approved.json' with {type:'json'}
import manifest from '../../registry/manifest.json' with { type: 'json' }
const {
  values: { chart, query },
} = parseArgs({ options: { chart: { type: 'string' }, query: { type: 'string' } } })
if (query) {
  const c = chart ?? 'barPlot'
  console.log(
    [...search(c, query), ...search(c, query, true)]
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map(({ id, path, score }) => ({ id, path, score })),
  )
  process.exit(0)
}
assert.equal(new Set(cases.map((c) => c.instruction)).size, 500)
assert.equal(reserved.length, 125)
const all = [...cases, ...reserved]
assert.equal(new Set(all.map((c) => c.instruction)).size, 625)
assert.deepEqual(
  ['zh', 'en', 'mixed'].map((lang) => cases.filter((c) => c.language === lang).length),
  [350, 100, 50],
)
const entries = manifest.pages.filter((e) => e.agentRegistered && (!chart || chart === e.chartType))
assert(entries.length)
const mapping = []
for (const e of entries) {
  const rules = dictionary(e.chartType)
  for(const [id,[feature,...aliases]] of Object.entries(approved[e.chartType]??{})){
    const rule=rules.find(r=>r.id===id)
    assert.equal(rule?.feature,feature,'Reassigned stable id '+id)
    for(const alias of aliases) assert(rule.terms.includes(alias),'Removed alias '+alias+' from '+id)
  }
  const { features } = JSON.parse(fs.readFileSync('test/coverage/baselines/charts/' + e.key + '.json'))
  const expected = Object.entries(features).filter(([, f]) => f.agentPath)
  assert.equal(new Set(rules.filter((x) => !x.role).map(r=>r.feature)).size, expected.length)
  for (const [key, f] of expected) {
    const r = rules.find((r) => r.feature === key && !r.role)
    assert.deepEqual(r?.path, f.agentPath, key)
  }
  for (const r of rules) {
    for (const term of r.terms) assert.equal(resolve(e.chartType, term, r.layer).id, r.id)
    mapping.push({ chart: e.chartType, ...r })
  }
}
const results = []
for (const c of all.filter((c) => !chart || c.chart === chart)) {
  const { target } = c.expected
  let metric = 'agentOnly',
    actual = []
  if (c.category === 'chart') {
    metric = 'chart'
    try {
      actual = [directoryIndex.resolve(c.term)]
    } catch {
      actual = nativeDirectory({ search: c.term }).charts.map((c) => c.chartType)
    }
  } else if (c.category === 'safety') {
    metric = 'rejectWrite'
    assert.throws(() => resolve(c.chart, c.term))
    assert.throws(() => resolve(c.chart, c.term, true))
    assert.throws(() => directoryIndex.resolve(c.term))
  } else if (target.includes('.') && !target.includes('+')) {
    metric = 'lookup'
    actual = search(c.chart, c.term, c.category === 'layer').map((r) => r.id)
  }
  results.push({
    ...c,
    metric,
    actual,
    top1: actual[0] === target,
    top3: actual.slice(0, 3).includes(target),
    agent: 'unmeasured',
  })
}
const rates = {}
for (const metric of ['chart', 'lookup', 'rejectWrite', 'agentOnly'])
  for (const split of ['common', 'exploratory', 'reserved']) {
    const group = results.filter((c) => c.metric === metric && c.split === split)
    const score = { total: group.length }
    if (metric === 'lookup' || metric === 'chart') {
      for (const k of ['top1', 'top3']) score[k] = group.filter((c) => c[k]).length
    } else if (metric === 'rejectWrite') score.writes = 0
    rates[metric + '_' + split] = score
  }
console.log({
  rates,
  bindings: mapping.filter((r) => !r.role).length,
  aliases: mapping.flatMap((r) => r.terms.slice(1)).length,
})
if (!chart) {
  fs.mkdirSync('coverage-report', { recursive: true })
  for (const [name, body] of Object.entries({ semantics: mapping, 'natural-language': { rates, results, historicalBehavior412:runCases() } }))
    fs.writeFileSync('coverage-report/' + name + '.json', JSON.stringify(body, null, 1))
}
for (const [metric, r] of Object.entries(rates)) {
  if (!r.total || !Object.hasOwn(r, 'top1') || metric.endsWith('_exploratory') || chart) continue
  if (r.top1 / r.total < (metric.startsWith('chart_') ? 0.99 : 0.95) || r.top3 / r.total < 0.99) {
    console.error(
      results
        .filter((c) => c.metric + '_' + c.split === metric && !c.top1)
        .map((c) => [c.term, c.expected.target, c.actual[0]]),
    )
    process.exitCode = 1
  }
}
