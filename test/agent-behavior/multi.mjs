import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// Public SDK probes only. Saved drawing and SVG are independent checks, never
// part of the measured 12-turn trace.
export async function multi({ run, call, meta, page, file, layer, cases }) {
  const current = () => meta().base
  const raw = async () => {
    const r = await run('save_json', { base: current() })
    const { originalData, figureData, layer, styleData } = JSON.parse(
      await readFile(r.content[0].text, 'utf8'),
    )
    return { originalData, figureData, layer, styleData }
  }
  const list = async () => JSON.parse((await run('manage_layers', { action: 'list' })).content[0].text).layers
  const sig = async () =>
    page
      .locator('.bar-rect-style')
      .first()
      .evaluate((el) => el.ownerSVGElement.outerHTML)
  const apply = (...operations) => run('manage_layers', { base: current(), action: 'apply', operations })
  const edit = (...changes) => run('update_controls', { base: current(), changes })
  const prior = await readFile(file)
  const block = (column) => ({
    ...layer,
    name: 'Shared',
    source: { table: 'groups', columns: [column], key: 'Sample' },
  })
  await run('draw_chart', {
    base: current(),
    tables: [
      { role: 'main', file, sheet: 'Expression', columns: { label: 'Sample', value: 'Expression' } },
      { role: 'layer', name: 'groups', file, sheet: 'Groups' },
    ],
    layers: [block('Treatment'), block('Tissue'), { ...block('Treatment'), name: 'Other' }],
  })
  const [a, b, c] = (await list()).map((o) => o.layerId)
  assert.equal(new Set([a, b, c]).size, 3)
  const initial = await raw(),
    svg = await sig(),
    base = current(),
    revision = meta().revision
  const size = { id: 'layer.labels.size', unit: 'pt', value: 8 }
  const second = { ...size, select:{order:[2]} }
  for (const [name, body, code] of [
    ['update_controls', { changes: [{ ...size,  }] }, 'TARGET_AMBIGUOUS'],
    [
      'update_controls',
      { changes: [size, { id: 'canvas.width', value: 90, unit: 'mm' }] },
      'TARGET_AMBIGUOUS',
    ],
    ['update_controls', { changes: [{ ...size, select:{all:true,count:2} }] }, 'TARGET_COUNT_MISMATCH'],
    [
      'manage_layers',
      {
        action: 'apply',
        operations: [
          { op: 'rename', layerId:a, name: 'Lost' },
          { op:'delete',select:{all:true} },
        ],
      },
      'TARGET_SCOPE_CONFLICT',
    ],
    [
      'manage_layers',
      {
        action: 'apply',
        operations: [
          { op: 'update', layerId:b, changes: [{ path: ['legend', 'Position', 'x'], value:20,target:a }] },
        ],
      },
      'TARGET_SCOPE_CONFLICT',
    ],
    ['draw_chart', { mode: 'refresh', changes: [{ ...size,target:'L999' }] }, 'REFERENCE_EXPIRED'],
    [
      'update_controls',
      { changes: [{ id: size.id, op: 'copy', target:b }] },
      'TARGET_NOT_FOUND',
    ],
    [
      'update_controls',
      {
        changes: [
          { id: size.id, op: 'copy', target:b,from:a },
          { id: size.id, op: 'copy', target:a,from:b },
        ],
      },
      'VALIDATION_ERROR',
    ],
  ]) {
    const r = await call(name, { base, ...body })
    assert(r.isError && !r.content.some((x) => x.type === 'image'))
    assert.equal(r.structuredContent.code, code)
    assert.equal((await run('get_canvas')).structuredContent.base, base)
    cases.push({ name, rejected: code, revision })
  }
  assert.deepEqual(await raw(), initial)
  assert.equal(await sig(), svg)
  assert.deepEqual(await readFile(file), prior)
  const rename = await apply({ op: 'rename', layerId:a, name: 'Renamed' })
  assert.equal(rename.structuredContent.updated[0].ref, a)
  const turned = await edit(second)
  assert.equal(turned.structuredContent.applied[0].layerId, b)
  const old = meta().revision
  const result = await apply({ op: 'delete', layerId:a })
  assert.deepEqual(result.structuredContent.order, [b, c])
  const previous = await edit({ ...size, target:b, value: 7 })
  assert.equal(previous.structuredContent.applied[0].layerId, b)
  const now = await edit(second)
  assert.equal(now.structuredContent.applied[0].layerId, c)
  await run('restore_revision', { base: current(), revision: old })
  assert.deepEqual(
    (await list()).map((x) => x.layerId),
    [a, b, c],
  )
  const after = await call('update_controls', { base: current(), changes: [{ id: 'last', op: 'step' }] })
  assert.equal(after.structuredContent.code, 'TARGET_CONTEXT_EXPIRED')
  assert(!/scopeText|intentText|clarificationId|刚才的第二条色带/.test(JSON.stringify(await raw())))
  cases.push({
    name: 'three layers / native order / historical identity / SVG, JSON and file unchanged on refusal',
    revision: meta().revision,
  })
}
