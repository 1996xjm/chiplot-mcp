const structural = ['list', 'list_tables', 'describe', 'describe_table']
const layout = /^(?:canvas\.(width|height|margin\.)|legend\.Position|layer\.legend\..*\.[xy]$)/
const checks = ['get_canvas', 'get_controls', 'describe_chart', 'inspect_table', 'get_preview']
export function classify(rounds) {
  const history = []
  let known = false,
    objects = false,
    uncertain = false
  for (const round of rounds) {
    let wrote = false,
      saved = false,
      blocked = false
    const seen = new Set()
    const calls = []
    for (const t of round.tools) {
      const n = t.name,
        layerRead = n === 'manage_layers' && structural.includes(t.action)
      const query = checks.includes(n) || layerRead
      const search = t.queries?.length ? JSON.stringify(t.queries) : null
      const success = t.status === 'completed'
      let category = '执行',
        duplicate = false
      if (n === 'open_canvas') {
        category = '连接'
        known = false
        objects = false
      } else if (uncertain || round.recovery) category = '异常恢复'
      else if ((round.explicitCheck||t.geometry) && query) category = '必要查询'
      else if (query) {
        if (n === 'get_canvas' && !known) category = '连接'
        else if (saved) category = '保存后回读'
        else if (wrote) category = '操作后回读'
        else if (n === 'get_canvas' && known) category = '重复状态查询'
        else if (layerRead && t.action === 'list' && objects) category = '重复对象查询'
        else if (n === 'get_controls' && search && seen.has(search)) category = '重复控件查询'
        else category = n === 'inspect_table' || round.requiredQuery ? '必要查询' : '待复核'
        duplicate = /重复|回读/.test(category)
      } else if (blocked && !round.clarified) category = '拒绝后重试待核对'
      else if (t.error?.startsWith('TARGET_') || t.error === 'DATA_RELATION_CONFLICT') category = '必要确认'
      else if (!success) category = '失败待复核'
      if (search) seen.add(search)
      const unexpected = (t.changes ?? []).filter(
        (p) => round.forbiddenProperties?.includes(p) || (round.allowLayout === false && layout.test(p)),
      )
      if (unexpected.length) category = '额外修改请求'
      if (success && n === 'get_canvas') known = true
      if (success && layerRead && t.action === 'list') objects = true
      if (success && !query && n !== 'open_canvas') {
        wrote = true
        seen.clear()
        known = true
        if (['save_json', 'export_figure'].includes(n)) saved = true
        if (n === 'restore_revision') objects = false
        if (t.hasLayers || t.action === 'apply') objects = true
      }
      blocked ||= !!t.error?.startsWith('TARGET_')
      uncertain = !success && (!t.error || /TIMEOUT|CONNECTION|REVISION/.test(t.error))
      calls.push({ ...t, category, duplicate, unexpected })
    }
    history.push({ ...round, calls: calls.length, tools: calls })
  }
  const all = history.flatMap((r) => r.tools)
  const duplicates = all.filter((x) => x.duplicate).length
  return {
    rounds: history,
    calls: all.length,
    duplicates,
    duplicateRate: all.length ? duplicates / all.length : null,
    unexpected: all.filter((t) => t.unexpected.length).length,
    toolMs: all.reduce((n, t) => n + (t.ms ?? 0), 0),
  }
}
export function comparison(live) {
  const groups = live.groups.map((g) => ({ ...g, ...classify(g.rounds) }))
  // A clarification is an extra turn, never a substitute for another task.
  const suites = new Map([
    ['图层原流程', [0, 12]],
    ['气温连续编辑', [12, 24]],
    ['复合编辑', [24, 33]],
    ['多对象保护', [33, 42]],
    ['网络图', [42, 48]],
  ])
  if(live.version==='0.4.13')suites.set('自主布局',[48,60])
  const finished = groups.filter((g) => {
    if (!g.complete || !suites.has(g.name)) return false
    const [first, end] = suites.get(g.name)
    const done = new Set(g.rounds.filter((r) => r.status === 'completed').map((r) => r.index))
    for (let n = first; n < end; n++) if (!done.has(n)) return false
    return true
  })
  const sessions = [...new Set(finished.map((g) => g.session))].filter(
    (id) =>
      id != null &&
      [...suites.keys()].every((name) => finished.some((g) => g.session === id && g.name === name)),
  )
  const medians = {}
  for (const name of ['图层原流程', '气温连续编辑']) {
    const trials = finished.filter((g) => g.name === name)
    const calls = trials.map((g) => g.calls).sort((a, b) => a - b)
    medians[name] =
      new Set(trials.map((t) => t.session)).size >= 3
        ? (calls[Math.floor(calls.length / 2)] + calls[Math.floor((calls.length - 1) / 2)]) / 2
        : null
  }
  const total = groups.reduce((n, g) => n + g.calls, 0)
  const duplicateRate = total ? groups.reduce((n, g) => n + g.duplicates, 0) / total : null
  const complete =
    live.fullSuite === true && sessions.length >= 3 && Object.values(medians).every((n) => n !== null)
  const passed =
    complete &&
    medians['图层原流程'] <= 20 &&
    medians['气温连续编辑'] <= 18 &&
    duplicateRate <= 0.1 &&
    live.completionRate >= 0.95 &&
    live.clarificationRate === 1 &&
    live.violations === 0 &&
    live.explicitBatchRate === 1 &&
    groups.every((g) => !g.unexpected)
  return { version: live.version, groups, sessions, medians, total, duplicateRate, complete, passed }
}
