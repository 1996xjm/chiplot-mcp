import { dataChecks } from '../verification/data.mjs'
import assert from 'node:assert/strict'
import { leaves, signature, family, pathKey } from '../inventory/controls.mjs'
import { bind } from '../mapping/features.mjs'
import { heatmapCanvas } from '../renderers/canvas.mjs'
import { controls } from '../discovery/controls.mjs'
import { inspectBar } from '../verification/inspect.mjs'
import { effects } from '../verification/effects.mjs'
import { exportFiles, exportChecks } from '../verification/figureExport.mjs'
import { operations } from '../verification/operations.mjs'
import { set } from '../fixtures/bar.mjs'

export const profiles = {
  'barPlot.svg': { level: 'full', inspect: inspectBar, cases: [effects, exportChecks, dataChecks, operations] },
  'networkPlot.svg': { level: 'sample', test: network },
  'piePlot.svg': { level: 'sample', test: pie },
  'heatmap.svg': { level: 'sample', test: heatmap },
  'heatmap.canvas': { level: 'sample', test: heatmap },
}
export async function sample(s, r) {
  const state = await s.native()
  r.layerTypes = state.types
  r.nativeControls = leaves(state).map((f) => ({ path: family(f.path), ...signature(f) }))
  r.testOnly = !r.entry.agentRegistered
  r.sample = await profiles[r.entry.key].test(s, r, state)
  if(r.testOnly){
    const probe=await s.page.evaluate(()=>window.measureFixture())
    assert(probe.canvas.width>0&&(probe.bitmap||probe.groups.some(g=>g.visible&&g.kind!=='plot')))
    if(r.entry.renderer==='canvas')assert(probe.bitmap.bounds.width>0&&probe.bitmap.text.width>0)
    if(r.entry.key==='piePlot.svg')assert.equal(probe.groups.find(g=>g.kind==='slices').count,r.sample.dynamicColors)
    r.sample.geometry=probe
  }
}
async function network(s, r) {
  await s.draw({
    tables: ['Nodes', 'Edges'].map((sheet) => ({
      role: sheet.toLowerCase(),
      sheet,
      file: 'network_example.xlsx',
    })),
  })
  const state = await s.native()
  const items = bind(r, leaves(state), await controls(s))
  const positions = (await s.save()).drawing.layoutNodePositions
  assert.equal(positions.length, 6)
  const changes = [
    set('node', 'Point style', 'fill', '#2378ab'),
    set('node', 'Point style', 'size', 75),
    set('link', 'Link style', 'stroke-width', 0.75, 'pt'),
  ]
  await s.change(changes)
  assert.deepEqual((await s.save()).drawing.layoutNodePositions, positions)
  const images = await exportFiles(s)
  assert(images[0].svg.includes('rgb(35, 120, 171)'))
  assert.deepEqual((await s.save()).drawing.layoutNodePositions,positions)
  const after = await s.native()
  assert.equal(after.figure.node['Point style'].fill.value, '#2378ab')
  assert.equal(after.figure.node['Point style'].size.value, 75)
  assert.equal(after.figure.link['Link style']['stroke-width'].value, 1)
  assert(state.types.includes('color categories of nodes') && state.types.includes('thickness of links'))
  return {
    mapped: items.length,
    nodes: positions.length,
    positions: 'stable', exported:images.map(f=>f.format),
    attributes: state.data.mainDataArr.map((t) => t.fileData.split('\n')[0]),
  }
}
async function pie(s, r, state) {
  const names = Object.keys(state.figure.pie['Custom color']).filter((k) => k !== 'switch')
  assert(names.length > 1)
  assert.equal(await s.page.locator('#svg .pie-path-style').count(), names.length)
  return { dynamicColors: names.length }
}
async function heatmap(s, r, state) {
  for (const axis of ['x', 'y']) assert(state.types.includes('color block of ' + axis + 'Axis'))
  const [marks,colors,pixels,width]=await s.page.evaluate(()=>window.testHeatmapExport())
  assert(marks>=6 && colors>6 && pixels===Math.round(width*2),JSON.stringify({marks,colors,pixels,width}))
  const output={marks,colors,pixels}
  if (r.entry.renderer === 'canvas') return {...await heatmapCanvas(s),output}
  const cells = await s.page.locator('#svg rect title').count()
  assert.equal(cells, 6)
  return { cells,output }
}
