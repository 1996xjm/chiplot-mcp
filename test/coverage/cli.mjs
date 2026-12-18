import path from 'node:path'
import { parseArgs } from 'node:util'
import { mkdir } from 'node:fs/promises'
import { inventory, mcp } from './inventory/pages.mjs'
import { suite } from './discovery/browser.mjs'
import { profiles, sample } from './profiles/reuse.mjs'
import { scenarios } from './verification/scenarios.mjs'
import {
  accept,
  baseline,
  candidate,
  compareInventory,
  exitCode,
  finalize,
  read,
} from './reporting/regression.mjs'
import { report, clean } from './reporting/report.mjs'

async function run() {
  const bool = { type: 'boolean' },
    str = { type: 'string' }
  const { values: opt } = parseArgs({
    options: {
      chart: str,
      scope: str,
      feature: str,
      accept: str,
      quick: bool,
      full: bool,
      inventory: bool,
      all: bool,
      baseline: bool,
    },
  })
  const root = path.join(mcp, 'coverage-report')
  const dir = opt.inventory
    ? path.join(root, 'inventory')
    : opt.baseline
      ? path.join(root, 'review')
      : opt.feature || opt.scope || opt.quick
        ? path.join(root, 'focused')
        : root
  if (opt.accept) {
    if (!opt.baseline) throw Error('请使用 coverage:baseline -- --accept SHA256')
    await accept(dir, opt.accept)
    return
  }
  if (
    (opt.quick && opt.feature) ||
    (opt.scope && opt.feature) ||
    (opt.inventory && (opt.chart || opt.all || opt.scope || opt.feature)) ||
    (opt.quick && opt.full) ||
    (opt.baseline && (opt.scope || opt.feature || opt.quick || opt.inventory)) ||
    (opt.chart && opt.all) ||
    (opt.scope && !['controls', 'actions', 'layers'].includes(opt.scope))
  )
    throw Error('参数不兼容')
  const errors = [],
    issues = [],
    reports = []
  let inv = { pages: [], charts: 0, errors: [] }
  const mode = opt.inventory ? 'inventory' : opt.quick ? 'quick' : opt.scope || opt.feature ? 'focused' : 'full'
  await mkdir(dir, { recursive: true })
  try {
    inv = await inventory(profiles)
    const manifest = await read(path.join(baseline, 'manifest.json'))
    if (!manifest && !opt.baseline) errors.push('缺少入口基线')
    issues.push(...inv.errors, ...compareInventory(manifest, inv.pages, opt.baseline))
    const chart = opt.chart || 'barPlot'
    const pages = opt.inventory
      ? []
      : inv.pages.filter((e) => profiles[e.key] && (opt.all || chart === e.key || chart === e.chartType))
    if (!opt.inventory && !pages.length) errors.push('未配置图表 ' + chart)
    if (pages.length)
      await suite(pages, async (entry, session) => {
        const started = performance.now()
        const r = {
          entry,
          baseline,
          output: dir,
          errors: [],
          issues: [],
          features: [],
          checks: [],
          agentOnly: [],
          images: [],
        }
        reports.push(r)
        console.log('Testing', entry.key)
        try {
          await session(async (s) => {
            r.tools = s.tools
            if (entry.coverageLevel === 'sample') return sample(s, r)
            const profile = profiles[entry.key]
            await profile.inspect(s, r, opt)
            await scenarios(
              r,
              opt,
              profile.cases.flatMap((group) => group(s, r, opt, session)),
            )
          })
        } catch (e) {
          r.errors.push(clean(e.message.slice(0, 450)))
        }
        const old = await read(path.join(baseline, 'charts', entry.key + '.json'))
        if (!old && !opt.baseline) r.errors.push('缺少审核基线')
        finalize(r, opt, old)
        r.durationMs = Math.round(performance.now() - started)
        errors.push(...r.errors.map((m) => entry.key + ' ' + m))
        issues.push(...r.issues.map((m) => entry.key + ' ' + m))
      })
    if (pages.length !== reports.length) errors.push('未完成全部页面')
  } catch (e) {
    errors.push(clean(e.message.slice(0, 500)))
  }
  if (opt.baseline) {
    try {
      console.log('候选 SHA256', await candidate(dir, inv, reports, errors, issues))
    } catch (e) {
      console.warn(e.message)
      if (!issues.length && !errors.length) errors.push(e.message)
    }
  }
  await report(dir, inv, reports, mode, errors, issues)
  process.exitCode = exitCode(errors, issues)
}
run().catch((e) => {
  console.error(clean(e.message))
  process.exitCode = 2
})
