import { indexByPath, featureId, pathKey, signature, types, family } from '../inventory/controls.mjs'

export function record(report, definition) {
  const { id, scope } = definition
  const old = report.features.find((x) => x.id === id)
  if (old) return old
  const f = {
    chartType: report.entry.chartType,
    renderer: report.entry.renderer,
    category: scope,
    ...definition,
    verification: {},
    evidence: [],
  }
  report.features.push(f)
  return f
}
export function bind(report, native, agent, variant = 'base', scope = 'main') {
  const byPath = indexByPath(agent)
  const bound = []
  for (const leaf of native) {
    if (['button', 'file'].includes(leaf.type)) continue
    const item = byPath.get(pathKey(leaf.path))
    const id = featureId(scope, leaf.path)
    const support = !Object.hasOwn(types, leaf.type)
      ? 'unclassified'
      : !item
        ? 'missing'
        : types[leaf.type] !== item.type ||
            (leaf.type === 'opt' && JSON.stringify(leaf.options) !== JSON.stringify(item.options))
          ? 'partial'
          : 'direct'
    const f = record(report, {
      id,
      scope,
      category: leaf.path[0],
      nativePath: family(leaf.path),
      nativeType: leaf.type,
      agentTool: scope === 'main' ? 'update_controls' : 'manage_layers',
      support,
      variants: {},
      source: scope === 'main' ? 'figureData / styleData' : 'layerStatistic',
    })
    if (support !== 'direct') f.support = support
    if (!f.variants[variant]) {
      const { type, options, enabledBy, min, max, unit, step } = item || {}
      f.variants[variant] = {
        native: signature(leaf),
        agent: item ? { type, options, enabledBy, min, max, unit, step } : null,
        instances: 0,
      }
    }
    f.variants[variant].instances++
    if (item) f.agentPath = family(item.path)
    const el = report.ui?.find((x) => x.key === leaf.path.join(''))
    if (el) f.ui = { visible: el.visible, disabled: el.disabled }
    if (support === 'direct') bound.push({ item, leaf, f, variant })
    else f.reason = item ? '原生类型尚未映射' : '完整 MCP 控件查询未返回该路径'
  }
  const raw = indexByPath(native)
  for (const item of agent) if (!raw.has(pathKey(item.path))) report.agentOnly.push(item.path)
  return bound
}
export function mark(f, stage, status, details) {
  const prev = f.verification[stage]
  if (!['failed', 'blocked'].includes(prev)) f.verification[stage] = status
  f.evidence.push({ stage, status, ...details })
}
export async function attempt(report, f, stage, details, task) {
  try {
    await task()
    mark(f, stage, 'passed', details)
  } catch (e) {
    const message = e.message.slice(0, 340)
    const blocked = e.name === 'TimeoutError' || e.incomplete
    mark(f, stage, blocked ? 'blocked' : 'failed', { ...details, message })
    if (blocked) report.errors.push(f.id + ' ' + message)
    console.warn(f.id, details.variant ?? '', e.name)
  }
}
export function resolved(report, tool, support) {
  return tool && !report.tools.includes(tool) ? 'missing' : support
}
export function requireComplete(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { incomplete: true })
}
