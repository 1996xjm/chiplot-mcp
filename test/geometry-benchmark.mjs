import assert from 'node:assert/strict'
import { writeFile, readFile } from 'node:fs/promises'
export async function benchmark({ page, run, network, base, times }) {
  const cases = []
  const request = async (name, args) => {
    const response = await run(name, { base, ...args })
    base = response.structuredContent.base
    return response.structuredContent
  }
  const summary = async () => (await run('get_canvas', { geometry: 'summary' })).structuredContent.geometry
  const measure = (name, values) => {
    assert(values.length >= 20)
    const p95 = values.toSorted((a, b) => a - b)[Math.ceil(0.95 * values.length) - 1]
    return { name, samples: values.length, p95, unit: 'ms' }
  }
  let report
  if (network) {
    const tables = [
      { role: 'nodes', data: [['id'], ...Array.from({ length: 2000 }, (_, i) => [i])] },
      {
        role: 'edges',
        data: [
          ['source', 'target'],
          ...Array.from({ length: 5000 }, (_, i) => [i % 2000, (i + 1 + Math.floor(i / 2000)) % 2000]),
        ],
      },
    ]
    await request('draw_chart', { tables })
    const details = (await run('get_canvas', { geometry: 'objects' })).structuredContent.geometry
    assert.equal(details.objects.find((o) => o.kind === 'nodes').count, 2000)
    for (let i = 0; i < 20; i++)
      await request('update_controls', {
        changes: [{ id: 'node.fill', value: i % 2 ? '#112255' : '#5577AA' }],
      })
    report = [measure('network-2000-5000', [...times.values()])]
  } else {
    const main = {
      role: 'main',
      data: [
        ['S', 'Y', 'A', 'B'],
        ['a', 1, 'A1', 'B1'],
        ['b', 2, 'A1', 'B2'],
        ['c', 4, 'A2', 'B1'],
      ],
      name: 'main',
      columns: { label: 'S', value: 'Y' },
    }
    const layers = ['A', 'B'].map((key) => ({
      name: key,
      type: 'categoryColorBlock',
      target: 'category',
      source: { table: 'main', key: 'S', columns: [key] },
    }))
    const changes = [
      { id: 'canvas.width', value: 90, unit: 'mm' },
      { id: 'canvas.height', value: 73, unit: 'mm' },
    ]
    await request('draw_chart', { tables: [main], changes })
    for (let i = 0; i < 20; i++)
      await request('update_controls', { changes: [{ id: 'bar.fill', value: i % 2 ? 'blue' : 'red' }] })
    report = [measure('bar', [...times.values()])]
    times.clear()
    await request('draw_chart', { tables: [main], layers, changes })
    const initial = await summary()
    const prior = (await run('get_canvas', { geometry: 'objects', limit: 60 })).structuredContent.geometry
      .objects
    const legends = prior.filter((o) => o.kind === 'legend')
    assert.equal(legends.length, 2)
    const sequence = [
      ['title.text', (i) => 'Study ' + i],
      ['axis.y.ticks.size', (i) => 5 + i / 2, 'pt'],
      ['layer.block.thickness', (i) => 2 + i / 4, 'mm'],
      ['layer.legend.items.size', (i) => 5 + i / 4, 'pt'],
      ['bar.orientation', (i) => (i % 2 ? 'vertical' : 'horizontal')],
    ]
    for (const [id, value, unit] of sequence)
      for (let i = 0; i < 10; i++) {
        const edit = { id, value: value(i), unit, ...(id.startsWith('layer.') && { target: legends[0].ref }) }
        const m = await request('update_controls', { changes: [edit] })
        const after = await summary()
        assert.deepEqual(after.canvas, initial.canvas)
        const objects = (await run('get_canvas', { geometry: 'objects', limit: 60 })).structuredContent
          .geometry.objects
        assert.deepEqual(
          objects.filter((o) => o.kind === 'legend').map((o) => o.anchor),
          legends.map((o) => o.anchor),
        )
        if (id !== 'bar.orientation')
          assert.deepEqual(
            objects.filter((o) => o.kind === 'block')[1].bounds,
            prior.filter((o) => o.kind === 'block')[1].bounds,
          )
        cases.push({ id, value: edit.value, unit, revision: m.revision })
      }
    report.push(measure('bar-layers', [...times.values()]))
    await request('draw_chart', { tables: [main] })
    assert.equal(
      await page
        .locator('#svg [class*="legend-title-text-color-block"],#svg [class*="color-block-rect"]')
        .count(),
      0,
    )
    const svg = await run('export_figure', { base, outputs: [{ format: 'svg' }] })
    assert(
      !/legend-title-text-color-block|color-block-rect/.test(await readFile(svg.content[0].text, 'utf8')),
    )
    assert.equal((await run('get_canvas', { detail: 'full' })).structuredContent.history.length, 12)
  }
  console.log(report)
  await writeFile(
    'coverage-report/performance-' + (network ? 'network' : 'bar') + '.json',
    JSON.stringify({ report, cases }, null, 2),
  )
}
