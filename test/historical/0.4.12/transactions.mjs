import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { measure } from './metrics.mjs'

export async function verify({ page, call, run, trace, layer, meta, file }) {
  const cases = []
  const object = async (name, args) => JSON.parse((await run(name, args)).content[0].text)
  const edit = async (changes, more = {}, name = 'update_controls') => {
    const old = meta().revision
    const r = await run(name, { base: meta().base, changes, ...more })
    assert.equal(r.structuredContent.revision, old + 1)
    cases.push({
      name,
      ids: changes.map((c) => c.id),
      revision: old + 1,
      tokens: trace.at(-1).response.tokens,
    })
    return r.structuredContent
  }
  const fail = async (args) => {
    const old = meta().revision
    const r = await call('update_controls', { base: meta().base, ...args })
    assert(r.isError, JSON.stringify(r.structuredContent))
    assert.equal((await run('get_canvas')).structuredContent.revision, old)
    cases.push({ rejected: r.structuredContent.code, revision: old })
  }
  const main = async (search) => {
    const p = await object('get_controls', { search })
    assert(measure(p).tokens <= 300)
    return p.matches[0]
  }
  const { layers } = await object('manage_layers', { action: 'list' })
  const [a, b] = layers.map((l) => l.layerId)
  assert.match(a, /^L\d+$/)
  const bindings = {}
  for (const [name, filter] of [
    ['get_controls', {}],
    ['manage_layers', { action: 'describe', layerId: a }],
  ]) {
    const page = await object(name, { ...filter, detail: 'full', limit: 200 })
    assert(page.controls.length > 0)
    for (const c of page.controls) assert(c.id, JSON.stringify(c.path))
    bindings[name] = page.controls.length
  }
  const question = { id: 'layer.legend.items.size', op: 'step', value: 1 }
  const start = meta().base
  const svgBefore = await page
    .locator('.bar-rect-style')
    .first()
    .evaluate((el) => el.ownerSVGElement.outerHTML)
  const ambiguous = await call('update_controls', { base: start, changes: [question] })
  assert.equal(ambiguous.structuredContent.code, 'TARGET_AMBIGUOUS')
  const { clarificationId, candidates } = ambiguous.structuredContent
  assert.deepEqual(
    candidates.map((x) => x.ref),
    [a, b],
  )
  assert(measure(ambiguous).tokens <= 250)
  cases.push({ name: 'ambiguity', tokens: measure(ambiguous).tokens, revision: meta().revision })
  const queries = await object('get_controls', {
    queries: ['图例文字字号', '柱子颜色'],
    includeTargets: true,
  })
  assert.equal(queries.matches[0].id, question.id)
  assert.equal(queries.matches[0].targetCount, 2)
  assert(measure(queries).tokens <= 400)
  cases.push({ name: 'joint search', tokens: measure(queries).tokens, revision: meta().revision })
  for (const [wrong, code] of [
    [{ ...question, targets: [a, b] }, 'TARGET_SCOPE_REQUIRED'],
    [{ ...question, target: a, scopeText: '第二个图例' }, 'TARGET_SCOPE_CONFLICT'],
    [{ ...question, scopeText: '三个图例都' }, 'TARGET_COUNT_MISMATCH'],
    [{ path: ['canvas', 'Canvas scale', 'width'], value: 600 }, 'LAYOUT_INTENT_REQUIRED'],
  ]) {
    const rejected = await call('update_controls', { base: start, changes: [wrong] })
    assert.equal(rejected.structuredContent.code, code)
    assert(!rejected.content.some((x) => x.type === 'image'))
    cases.push({ rejected: code, revision: meta().revision })
  }
  assert.equal((await run('get_canvas')).structuredContent.base, start)
  assert.equal(
    await page
      .locator('.bar-rect-style')
      .first()
      .evaluate((el) => el.ownerSVGElement.outerHTML),
    svgBefore,
  )
  const ask = await call('update_controls', { base: start, changes: [question] })
  const answered = await edit([{ ...question, scopeText: '第二个' }], {
    clarificationId: ask.structuredContent.clarificationId,
  })
  assert.equal(answered.applied[0].layerId, b)
  await fail({ changes: [{ ...question, scopeText: '第一个' }], clarificationId })
  await run('manage_layers', {
    action: 'apply',
    base: meta().base,
    operations: [{ op: 'hide', scopeText: '第二条色带' }],
  })
  await edit([{ ...question, scopeText: '所有图例' }])
  assert.equal((await object('manage_layers', { action: 'list' })).layers[1].visible, false)
  const one = await edit([{ ...question, scopeText: '所有可见图例' }])
  assert.deepEqual(
    one.applied.map((x) => x.layerId),
    [a],
  )
  await run('manage_layers', {
    action: 'apply',
    base: meta().base,
    operations: [{ op: 'show', scopeText: '第二条色带' }],
  })
  const before = meta().base
  await edit([
    { id: '柱子颜色', value: '浅蓝色' },
    { id: 'bar.orientation', value: '横向' },
    { id: 'layer.labels.visible', targets: [a, b], scopeText: '两条色带都', value: true },
    { id: 'layer.labels.size', target: a, scopeText: '第一条色带', value: 7, unit: 'pt' },
  ])
  assert.equal((await main('柱子颜色')).value.toLowerCase(), '#add8e6')
  assert.equal((await main('bar.orientation')).value, 'horizontal')
  assert.equal(
    await page
      .locator('.bar-rect-style')
      .first()
      .evaluate((el) => getComputedStyle(el).fill),
    'rgb(173, 216, 230)',
  )
  assert.deepEqual(
    (await object('manage_layers', { action: 'list' })).layers.map((l) => l.layerId),
    [a, b],
  )
  await fail({ base: before, changes: [{ id: 'bar.gap', value: 0.2 }] })
  await fail({ changes: [{ id: '字号', value: 3 }] })
  await fail({
    changes: [
      { id: 'bar.fill', value: 'blue' },
      { id: '柱子颜色', value: 'red' },
    ],
  })
  await fail({
    changes: [
      { id: 'bar.fill', value: 'red' },
      { id: 'layer.labels.size', target: a, scopeText: '第一条色带', value: -100 },
    ],
  })
  assert.equal((await main('bar.fill')).value.toLowerCase(), '#add8e6')
  await edit([
    {
      id: 'layer.labels.size',
      target: b,
      scopeText: '第二条色带',
      op: 'copy',
      from: a,
      fromScopeText: '第一条',
    },
  ])
  const check = await object('manage_layers', { action: 'describe', layerId: b, search: '组名字号' })
  assert(Math.abs(check.matches[0].value - (7 * 96) / 72) < 0.01)
  const adjust = await edit([{ id: 'last', op: 'step', value: -1 }])
  assert.equal(adjust.applied[0].layerId, b)
  assert.equal(adjust.applied[0].value, 6.5)
  const state = (await run('get_canvas', { context: true })).structuredContent
  assert.equal(state.context.last.target, b)
  await edit([{ id: 'axis.y.ticks.size', value: 7, unit: 'pt' }])
  const step = await edit([{ id: 'last', op: 'step', value: 1 }])
  assert(Math.abs(step.applied[0].value - 7.5) < 0.01)
  await fail({ onConflict: 'retry_latest', changes: [{ id: 'axis.y.ticks.size', op: 'step', value: 1 }] })
  const s = await edit([{ id: 'last', op: 'add', unit: 'pt', value: 1 }])
  assert(Math.abs(s.applied[0].value - 8.5) < 0.01)
  const same = await run('update_controls', {
    base: s.base,
    changes: [{ id: 'axis.y.ticks.size', value: 8.5, unit: 'pt' }],
  })
  assert.equal(same.structuredContent.changed, false)
  assert(!same.content.some((c) => c.type === 'image'))
  const tables = [
    { role: 'main', file, sheet: 'Expression', columns: { label: 'Sample', value: 'Expression' } },
    { role: 'layer', name: 'groups', file, sheet: 'Groups' },
  ]
  const r = await run('draw_chart', {
    base: meta().base,
    tables,
    layers: [{ ...layer, source: { table: 'groups', key: 'Sample', columns: ['Treatment'] } }],
  })
  const target = r.structuredContent.layers[0].layerId
  assert.notEqual(target, a)
  await fail({ changes: [{ id: 'layer.labels.size', target: a, scopeText: '第一条色带', value: 7 }] })
  const updated = await readFile(new URL('../examples/bar_layers_updated.xlsx', import.meta.url))
  await writeFile(file, updated)
  await edit(
    [
      { id: 'bar.fill', value: '#3677c5' },
      { id: 'layer.labels.visible', target, value: true },
    ],
    { mode: 'refresh' },
    'draw_chart',
  )
  assert.equal((await main('bar.fill')).value.toLowerCase(), '#3677c5')
  const unchanged = await run('draw_chart', { mode: 'refresh', base: meta().base })
  assert.equal(unchanged.structuredContent.changed, false)
  const files = await run('export_figure', {
    base: meta().base,
    outputs: [{ format: 'svg' }, { format: 'transparent_png', dpi: 600 }],
  })
  const svg = await readFile(files.content[0].text, 'utf8')
  assert.match(svg, /bar-rect-style/)
  assert.match(svg, /color-block-rect-/)
  assert.equal((await readFile(files.content[1].text)).toString('hex', 0, 8), '89504e470d0a1a0a')
  // Explicit range changes must take precedence over a migrated constraint.
  await edit([{ id: 'axis.value.max', value: 30 }])
  const conflict = await readFile(new URL('../examples/bar_layers_axis_conflict.xlsx', import.meta.url))
  await writeFile(file, conflict)
  const prior = meta().revision
  const blocked = await call('draw_chart', { base: meta().base, mode: 'refresh' })
  assert.equal(blocked.structuredContent.code, 'DATA_STYLE_CONFLICT')
  assert.equal((await run('get_canvas')).structuredContent.revision, prior)
  cases.push({ rejected: blocked.structuredContent.code, revision: prior })
  await edit(
    [
      { id: 'axis.value.max', value: 60 },
      { id: 'layer.labels.size', target, value: 6, unit: 'pt' },
    ],
    { mode: 'refresh' },
    'draw_chart',
  )
  assert.equal((await main('axis.value.max')).value, 60)
  await edit([
    { id: 'axis.value.ticks.rotation', value: 20 },
    { id: 'bar.orientation', value: 'horizontal' },
  ])
  assert.equal((await main('axis.x.ticks.rotation')).value, 20)
  assert.equal((await main('axis.value.ticks.rotation')).value, 20)
  const previous = meta().revision
  await run('manage_layers', {
    action: 'apply',
    base: meta().base,
    operations: [{ op: 'delete', layerId: target }],
  })
  await fail({ changes: [{ id: 'layer.labels.visible', target, value: true }] })
  await run('restore_revision', { base: meta().base, revision: previous })
  assert.equal((await object('manage_layers', { action: 'list' })).layers[0].layerId, target)
  const minimal = await run('get_canvas')
  assert(measure(minimal).tokens <= 100)
  assert.equal((await run('get_canvas', { context: true })).structuredContent.context.last, undefined)
  cases.push({ name: 'restore_revision', revision: meta().revision, ids: ['stable layer identity'] })
  await (await import('./agent-behavior/multi.mjs')).multi({run,call,meta,page,file,layer,cases})
  await writeFile(
    'coverage-report/transactions.json',
    JSON.stringify({ bindings, cases, files: ['svg', 'transparent_png'], status: 'passed' }, null, 2),
  )
  console.log('Semantic transactions', cases.length, 'passed')
}
