import assert from 'node:assert/strict'
import { attempt, mark } from '../mapping/features.mjs'
import { featureId } from '../inventory/controls.mjs'

// Register the denominator before executing any scenario.
export async function scenarios(r, opt, items) {
  const selected = items.map(([id, stage, scope, related, run]) => {
    const ids = related.map((key) => (Array.isArray(key) ? featureId('main', key) : key))
    const row = { id, scope, verification: {}, evidence: [], stage, related: ids }
    r.checks.push(row)
    return { row, run }
  })
  for (const { row, run } of selected) {
    const { id, stage, scope, related } = row
    if (
      (opt.scope && opt.scope !== scope) ||
      (opt.feature && opt.feature !== id && !related.includes(opt.feature))
    )
      continue
    const details = {}
    await attempt(r, row, stage, details, async () => {
      await run(details)
    })
    const evidence = row.evidence[0]
    for (const f of r.features.filter((f) => related.includes(f.id)))
      mark(f, stage, evidence.status, { ...evidence, scenario: id })
  }
}
export function privateResult(x) {
  assert(
    !/PrivateGroup|Treatment|Control"|S2"|Sample|image\/png|previewPath|tableId|layerId/.test(
      JSON.stringify(x),
    ),
    '关闭分享后返回受保护内容',
  )
}
