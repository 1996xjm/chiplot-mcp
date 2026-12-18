import { isDeepStrictEqual } from 'node:util'
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { knownDefects } from '../profiles/barPlot.mjs'
import { mcp } from '../inventory/pages.mjs'

export const baseline = path.join(mcp, 'test/coverage/baselines')
export const digest = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex')
export const read = async (file) =>
  readFile(file, 'utf8')
    .then(JSON.parse)
    .catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
const supported = (f) => ['direct', 'equivalent'].includes(f.support)
const failed = (f) => Object.values(f.verification).includes('failed')
const count = (items, condition) => ({ passed: items.filter(condition).length, total: items.length })
export function rates(r) {
  const params = r.features.filter((f) => f.variants)
  const scenarios = (stages) =>
    count(
      r.checks.filter((c) => stages.includes(c.stage)),
      (c) => c.verification[c.stage] === 'passed',
    )
  const edits = (list) => count(list, (f) => f.verification.write === 'passed')
  const instances = (variant) => {
    const fields = params.filter((f) => f.variants[variant])
    return {
      passed: fields
        .flatMap((f) => f.evidence)
        .filter((e) => e.variant === variant && e.stage === 'write' && e.status === 'passed').length,
      total: fields.reduce((n, f) => n + f.variants[variant].instances, 0),
    }
  }
  return {
    classified: count(r.features, (f) => f.support !== 'unclassified'),
    supported: count(
      r.features.filter((f) => f.support !== 'manual'),
      supported,
    ),
    parameters: edits(params),
    main: edits(params.filter((f) => f.scope === 'main')),
    layers: edits(params.filter((f) => f.scope !== 'main')),
    base: instances('base'),
    x: instances('x'),
    y: instances('y'),
    render: scenarios(['render']),
    formats: count(r.features.filter(f=>f.origins?.some(o=>o.startsWith('Save figure / '))),supported),
    ...Object.fromEntries(['formats','dimensions','layers','safety'].map(name=>['files_'+name,
      count(r.checks.filter(c=>c.id==='file.'+name),c=>c.verification.operation==='passed')])),
    dataManagement: count(r.checks.filter(c=>c.id.startsWith('source.')),c=>c.verification.operation==='passed'),
    operations: scenarios(['operation', 'restore']),
  }
}
export function snapshot(r) {
  const features = Object.fromEntries(
    r.features
      .map((f) => {
        const { id, support, nativePath, agentPath, agentTool, variants, origins } = f
        return [
          id,
          {
            support,
            nativePath,
            agentPath,
            agentTool,
            variants,
            sources: origins?.map((o) => o.replace(/#\d+ /, ' ')).sort(),
          },
        ]
      })
      .sort(([a], [b]) => a.localeCompare(b, 'en')),
  )
  return JSON.parse(
    JSON.stringify({
      entry: r.entry,
      features,
      types: r.layerTypes,
      controls: r.nativeControls,
      checks: r.checks.map((c) => [c.id, c.stage]).sort(),
      images: r.images.map((x) => x.file).sort(),
      agentOnly: r.agentOnly,
    }),
  )
}
// Reviewed additive options only. Every prior choice, its relative order,
// native binding and other constraints must remain identical.
function addedOptions(before, after) {
  if (isDeepStrictEqual(before, after)) return true
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object' ||
      Array.isArray(before) !== Array.isArray(after) || !isDeepStrictEqual(Object.keys(before),Object.keys(after))) return false
  return Object.keys(before).every(key=>{
    const a=before[key], b=after[key]
    if (key==='options' && Array.isArray(a) && Array.isArray(b))
      return new Set(b).size===b.length && isDeepStrictEqual(a,b.filter(v=>a.includes(v)))
    return addedOptions(a,b)
  })
}
export function compare(prev, next, full = true, review = false) {
  const issues = [],
    changes = []
  if (!prev) return { issues, changes: ['初始盘点'] }
  for (const [id, old] of Object.entries(prev.features)) {
    const now = next.features[id]
    if (!now) {
      issues.push('原生功能消失 ' + id)
      continue
    }
    if (!isDeepStrictEqual(old, now)) {
      if (!supported(old) && supported(now) && isDeepStrictEqual(old.nativePath, now.nativePath))
        changes.push('新增支持 ' + id)
      else if (review && addedOptions(old, now)) changes.push('选项扩展待审核 ' + id)
      else issues.push('映射、参数约束或支持状态改变 ' + id)
    }
  }
  for (const [id, f] of Object.entries(next.features))
    if (!Object.hasOwn(prev.features, id)) {
      const target = review && f.support !== 'unclassified' ? changes : issues
      target.push('新增待审核功能 ' + id)
    }
  for (const key of ['entry', 'types', 'controls', 'agentOnly', ...(full ? ['checks', 'images'] : [])]) {
    if (!isDeepStrictEqual(prev[key], next[key])) {
      const added =
        review &&
        ['checks', 'images', 'types'].includes(key) &&
        Array.isArray(next[key]) &&
        prev[key]?.every((x) => next[key].some((y) => isDeepStrictEqual(x, y)))
      const target = added || (review && key==='controls' && addedOptions(prev[key],next[key])) ? changes : issues
      target.push('检测范围或结构变化 ' + key)
    }
  }
  return { issues, changes }
}

// A historical failure is still red. Never approve a new failure as a baseline update.
export function existingDefect(f) {
  return (
    f.chartType === 'barPlot' &&
    knownDefects.find(
      ({ id, reason, ...match }) =>
        id === f.id &&
        f.evidence.some((e) => e.status === 'failed' && Object.entries(match).every(([k, v]) => e[k] === v)),
    )
  )
}
export function finalize(r, opt, old) {
  const formal = !opt.quick && !opt.feature && !opt.scope
  const audit = r.entry.coverageLevel === 'full'
  for (const f of r.features) {
    if (f.support === 'unclassified') r.issues.push('未分类 ' + f.id)
    if (existingDefect(f)) f.reason = existingDefect(f).reason
    if (failed(f)) r.issues.push('验证失败 ' + f.id)
    if (f.variants && audit && formal && supported(f)) {
      const n = Object.values(f.variants).reduce((sum, v) => sum + v.instances, 0)
      if (f.evidence.filter((e) => e.stage === 'write').length !== n) r.errors.push('逐项写入不完整 ' + f.id)
    }
    for (const stage of ['write', 'render', 'operation', 'restore']) {
      const applies =
        stage === 'write' ? !!f.variants : r.checks.some((c) => c.stage === stage && c.related.includes(f.id))
      f.verification[stage] ??= applies ? 'not_run' : 'not_applicable'
    }
  }
  if (opt.feature && ![...r.features, ...r.checks].some((f) => f.id === opt.feature))
    r.errors.push('未知功能 ' + opt.feature)
  for (const c of r.checks) {
    if (failed(c)) r.issues.push('场景失败 ' + c.id)
    if (formal && !c.verification[c.stage]) r.errors.push('场景未运行 ' + c.id)
  }
  if (audit && formal && !r.checks.length) r.errors.push('未注册验收场景')
  if (!audit && !r.sample) r.errors.push('跨图验证未完成')
  if (old?.known?.length && formal && !r.features.some(existingDefect) && !r.issues.length && !r.errors.length)
    r.resolved = old.known
  const next = snapshot(r)
  const diff = compare(old, next, formal, opt.baseline)
  r.changes = [...diff.changes, ...(r.resolved || []).map((label) => '已修复，待审核 ' + label)]
  r.issues.push(...diff.issues)
  r.rates = audit ? rates(r) : null
  r.complete = formal && !r.errors.length
  r.result = r.errors.length
    ? 'incomplete'
    : r.issues.length
      ? 'failed'
      : !formal
        ? 'limited'
        : audit
          ? 'passed'
          : 'sample'
  return next
}
export function compareInventory(prev, entries, review = false) {
  if (!prev) return []
  const keys = entries.map((p) => p.key)
  return [
    ...prev.filter((p) => !keys.includes(p.key)).map((p) => '入口删除 ' + p.key),
    ...entries
      .filter(
        (p) => (!review || prev.some((o) => o.key === p.key)) && !prev.some((old) => isDeepStrictEqual(p, old)),
      )
      .map((p) => '新增或变更入口 ' + p.key),
  ]
}
export const exitCode = (errors, issues) => (errors.length ? 2 : issues.length ? 1 : 0)
export async function candidate(dir, inventory, reports, errors, issues) {
  if (errors.length || reports.some((r) => !r.complete)) throw Error('检测不完整，拒绝生成候选基线')
  const records = {}
  const capture = {}
  for (const r of reports) {
    const known = r.features.filter(existingDefect).map((f) => '验证失败 ' + f.id)
    const allowed = new Set(known)
    if (issues.some((i) => i.startsWith(r.entry.key + ' ') && !allowed.has(i.slice(r.entry.key.length + 1))))
      throw Error('请先处理回归或未分类项')
    const value = snapshot(r)
    const old = await read(path.join(baseline, 'charts', r.entry.key + '.json'))
    if (old && !old.known?.length && known.length) throw Error('禁止接受新失败')
    records[r.entry.key] = { ...value, known }
    for (const image of r.images) {
      const content = await readFile(path.join(dir, 'screenshots/actual', image.file))
      capture[image.file] = { env: image.env, hash: digest(content) }
    }
  }
  if (inventory.errors.length || issues.some((i) => !reports.some((r) => i.startsWith(r.entry.key + ' '))))
    throw Error('请先处理入口异常')
  const value = {
    pages: inventory.pages,
    records,
    capture,
    previous: digest((await read(path.join(baseline, 'manifest.json'))) || []),
  }
  await writeFile(path.join(dir, 'candidate.json'), JSON.stringify(value, null, 2))
  return digest(value)
}
export async function accept(dir, sha) {
  const value = await read(path.join(dir, 'candidate.json'))
  if (!value || digest(value) !== sha) throw Error('候选摘要不匹配')
  const current = (await read(path.join(baseline, 'manifest.json'))) || []
  if (value.previous !== digest(current) || compareInventory(current, value.pages, true).length)
    throw Error('入口基线已变化')
  const copy = []
  for (const [key, record] of Object.entries(value.records)) {
    if (!/^[\w-]+\.(svg|canvas)$/.test(key) || record.entry.key !== key) throw Error('无效入口')
    const prev = await read(path.join(baseline, 'charts', key + '.json'))
    if (
      compare(prev, record, true, true).issues.length ||
      Object.values(record.features).some((f) => f.support === 'unclassified')
    )
      throw Error('存在未处理差异')
  }
  for (const [file, { env, hash }] of Object.entries(value.capture)) {
    if (!/^[\w.-]+\.png$/.test(file) || !/^[\w-]+-[\w-]+-[\d.]+$/.test(env)) throw Error('无效截图')
    const source = path.join(dir, 'screenshots/actual', file)
    if (digest(await readFile(source)) !== hash) throw Error('截图变化，请重新审核')
    copy.push({ source, env, file })
  }
  await mkdir(path.join(baseline, 'charts'), { recursive: true })
  for (const [key, record] of Object.entries(value.records))
    await writeFile(path.join(baseline, 'charts', key + '.json'), JSON.stringify(record, null, 2) + '\n')
  for (const { source, env, file } of copy) {
    await mkdir(path.join(baseline, 'screenshots', env), { recursive: true })
    await copyFile(source, path.join(baseline, 'screenshots', env, file))
  }
  await writeFile(path.join(baseline, 'manifest.json'), JSON.stringify(value.pages, null, 2) + '\n')
}
