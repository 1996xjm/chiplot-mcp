import { chartSpec } from '../../../charts.mjs'
import { scanTypes, scanActions } from '../inventory/actions.mjs'
import assert from 'node:assert/strict'
import { plain, layered } from '../fixtures/bar.mjs'
import { controls } from '../discovery/controls.mjs'
import { leaves, types } from '../inventory/controls.mjs'
import { bind } from '../mapping/features.mjs'
import { verifyParameters } from './parameters.mjs'
import * as profile from '../profiles/barPlot.mjs'

export async function inspectBar(s, r, opt) {
  const spec = await s.get('describe_chart', { detail: 'full' })
  assert.equal(spec.chartType, 'barPlot')
  for (const variant of ['base', 'x', 'y']) {
    const layer = variant !== 'base'
    const fixture = layer ? layered(variant) : plain()
    await s.draw(fixture)
    const state = await s.native()
    const native = leaves(state, layer)
    const agent = await controls(s, layer ? s.meta.layers[0].layerId : null)
    if (!layer) {
      scanTypes(r, state.types, chartSpec(spec.chartType).layers)
      const info = await s.get('manage_layers', { action: 'list' })
      assert(info.supported.some((c) => c.type === 'categoryColorBlock'))
    } else {
      assert.equal(state.layer.layerList[0].layerType, 'color block of ' + variant + 'Axis')
    }
    await scanActions(s, r, state, native, variant)
    const bound = bind(r, native, agent, variant, layer ? 'layer.categoryColorBlock' : 'main')
    console.log(
      variant,
      native.filter((f) => Object.hasOwn(types, f.type)).length,
      'native,',
      bound.length,
      'mapped',
    )
    if (!layer && bound.length < 146) r.issues.push('原有 146 个参数未全部映射')
    if (opt.scope && opt.scope !== (layer ? 'layers' : 'controls')) continue
    await verifyParameters(s, r, bound, { layer, fixture, profile, ...opt })
  }
}
