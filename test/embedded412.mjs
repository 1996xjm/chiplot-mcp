import { startClient } from './client.mjs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir = await mkdtemp(path.join(tmpdir(), 'cp412-'))
const { client, call } = await startClient(dir, 'http://127.0.0.1:4176', { name: 'Codex', internal: false })
const log = []
try {
  let base
  async function invoke(name, args) {
    const r = await call(name, args)
    if (r.isError) throw Error(name + ' ' + r.structuredContent.code)
    base = r.structuredContent?.base ?? base
    log.push({
      name,
      revision: r.structuredContent?.revision,
      png: r.content.some((c) => c.type === 'image'),
    })
    return r
  }
  const u = (await invoke('open_canvas', { chartType: 'barPlot', target: 'embedded' })).content[0].text
  assert(u.startsWith('http://127.0.0.1:4176/bar_plot.html#chiplot='))
  console.log(u)
  const state = (await invoke('get_canvas', { waitMs: 10000, detail: 'standard' })).structuredContent
  assert(state.features?.includes('semanticControls'), 'Editor unavailable or outdated')
  const data = [
    ['Day', 'Temperature'],
    ...Array.from([21, 23, 25, 22, 19, 20, 24], (n, i) => ['D' + (i + 1), n]),
  ]
  await invoke('draw_chart', { base, tables: [{ role: 'main', data }] })
  const update = (...changes) => invoke('update_controls', { base, changes })
  await update({ id: 'bar.fill', value: '浅蓝色' }, { id: 'bar.strokeWidth', value: 0 })
  await update({ id: 'bar.labels.visible', value: true }, { id: 'bar.labels.size', value: 6, unit: 'pt' })
  await update({ id: 'last', op: 'step', value: 1 })
  await update({ id: 'bar.orientation', value: '横向' })
  await update({ id: 'axis.value.ticks.rotation', value: 45 })
  await update({ id: 'axis.y.ticks.anchor', value: 'middle' })
  await update({ id: "canvas.width", intentText:"画布宽度增加 10%", op: 'multiply', value: 1.1 })
  await update({ id: 'axis.y.ticks.anchor', op: 'reset' })
  await invoke('export_figure', {
    base,
    outputs: [{ format: 'svg' }, { format: 'transparent_png', dpi: 600 }],
  })
  await invoke('restore_revision', { base, revision: 5 })
  await invoke('save_json', { base })
  assert.equal(log.length, 14)
  await writeFile(
    'coverage-report/embedded-0.4.12.json',
    JSON.stringify({ kind: 'SDK + Codex embedded', webVersion: state.webVersion, log }, null, 2),
  )
  console.log('passed', log.length)
} finally {
  await client.close()
  await rm(dir, { recursive: true, force: true })
}
