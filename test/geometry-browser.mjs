import assert from 'node:assert/strict'
import { writeFile, readFile } from 'node:fs/promises'
import { measure } from './metrics.mjs'
export async function inspectGeometry({ page, meta, run, call, cases }) {
  const current = () => meta().base
  const read = async (geometry, options = {}) => {
    const base = current()
    const r = await run('get_canvas', { geometry, ...options })
    assert.equal(r.structuredContent.base, base)
    assert.equal(r.content.length, 0)
    return r.structuredContent.geometry
  }
  const update = (body) => run('update_controls', { base: current(), ...body })
  const shots = []
  const capture = async (name) => {
    const summary = await read('summary')
    assert.equal(summary.canvas.width, 90)
    assert.equal(summary.canvas.height, 73)
    assert(measure(summary).tokens <= 250)
    const { objects } = await read('objects', { limit: 80 })
    const { issues } = await read('issues', { limit: 80 })
    const r = await run('get_preview', {})
    const filename = 'geometry-' + name + '.png'
    await writeFile(
      'coverage-report/' + filename,
      Buffer.from(r.content.find((c) => c.type === 'image').data, 'base64'),
    )
    shots.push({ name, filename, summary, objects, issues })
    return shots.at(-1)
  }
  const before = await capture('initial')
  const [a, b] = before.objects.filter((o) => o.kind === 'legend')
  assert(a.visible && b.visible)
  assert(
    before.issues.some((x) => x.a?.kind === 'block' && x.b.kind === 'block'),
    JSON.stringify(before.issues),
  )
  const frame = await read('objects', { targets: [b.ref], limit: 3 })
  assert(measure(frame).tokens <= 400)
  const previous = meta().revision
  const placements = [a, b].map((o, i) => ({
    target: o.ref,
    part: 'legend',
    anchor: 'topLeft',
    x: i ? 92 : 63,
    y: i ? 30 : 5,
  }))
  const edited = await update({
    changes: [
      { id: 'layer.legend.items.size', select: { all: true, count: 2 }, value: 7, unit: 'pt' },
      { id: 'layer.block.offset', target: b.ref, value: 11, unit: 'mm' },
      { id: 'layer.block.offset', target: a.ref, value: 6, unit: 'mm' },
      { id: 'layer.block.thickness', select: { all: true }, value: 3, unit: 'mm' },
      { id: 'layer.labels.offset', target: a.ref, value: 2.2, unit: 'mm' },
      { id: 'layer.labels.anchor', target: a.ref, value: 'middle' },
      { id: 'axis.x.ticks.rotation', value: 0 },
      { id: 'canvas.margin.right', value: 30, unit: 'mm' },
      { id: 'canvas.margin.bottom', value: 15, unit: 'mm' },
    ],
    placements,
  })
  assert.equal(edited.structuredContent.revision, previous + 1)
  const outside = await capture('overflow')
  assert(outside.issues.some((x) => x.ref === b.ref && x.kind === 'legend' && x.side === 'right'))
  const dest = { ...placements[1], x: 63 }
  await update({ placements: [dest] })
  const end = await capture('corrected')
  const legend = end.objects.find((o) => o.kind === 'legend' && o.ref === b.ref)
  assert(
    Math.abs(legend.bounds.x - dest.x) < 0.2 && Math.abs(legend.bounds.y - dest.y) < 0.2,
    JSON.stringify(legend),
  )
  assert(
    !end.issues.some(
      (o) =>
        (o.a?.kind === 'block' && o.b.kind === 'block') || (o.a?.kind === 'legend' && o.b.kind === 'legend'),
    ),
  )
  const observed = await page
    .locator('#svg text[class*="legend-title-text-color-block"]')
    .evaluateAll((nodes) =>
      nodes.map((el) => {
        const g = el.parentElement,
          bb = g.getBoundingClientRect(),
          origin = g.parentElement.getScreenCTM().inverse()
        const p = new DOMPoint(bb.x, bb.y).matrixTransform(origin)
        return [(p.x * 25.4) / 96, (p.y * 25.4) / 96]
      }),
    )
  assert(
    observed.some(([x, y]) => Math.abs(x - 63) < 0.2 && Math.abs(y - 30) < 0.2),
    JSON.stringify(observed),
  )
  const conflict = await call('update_controls', {
    base: current(),
    changes: [{ id: 'layer.legend.position.x', target: b.ref, value: 0 }],
    placements: [dest],
  })
  assert(conflict.isError)
  const status = (await run('get_canvas', { detail: 'full' })).structuredContent
  assert(status.history.at(-1).changed.includes('layer.legend.position.x'))
  assert.deepEqual(status.history.at(-1).targets, [b.ref])
  const json = JSON.parse(
    await readFile((await run('save_json', { base: current() })).content[0].text, 'utf8'),
  )
  assert(!JSON.stringify(json).includes('placements'))
  await update({
    changes: [{ id: 'layer.legend.position.x', target: b.ref, op: 'add', value: -4, unit: 'mm' }],
  })
  const shifted = (await read('objects', { targets: [b.ref] })).objects.find((o) => o.kind === 'legend')
  assert(Math.abs(shifted.bounds.x - 59) < 0.2)
  await run('restore_revision', { base: current(), revision: previous })
  assert.deepEqual((await read('objects', { limit: 80 })).objects, before.objects)
  await writeFile('coverage-report/geometry.json', JSON.stringify({ shots, observed }, null, 2))
  cases.push({
    name: 'bounds, collision, placement, compound readback, relative motion, restore',
    revision: meta().revision,
  })
}
