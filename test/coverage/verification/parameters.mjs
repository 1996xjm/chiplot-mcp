import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { leaves, pathKey, indexByPath } from '../inventory/controls.mjs'
import { controls } from '../discovery/controls.mjs'
import { attempt, requireComplete, mark } from '../mapping/features.mjs'

export function alternative(item, special = () => undefined) {
  const { value, type, options, min, max, step, path } = item
  const custom = special(path)
  if (custom !== undefined) return custom
  switch (type) {
    case 'boolean':
      return !value
    case 'option':
      return options.find((x) => x !== value && x !== 'auto')
    case 'palette':
      return ['#345678', '#789abc', '#bc4567']
    case 'color':
      return value === '#345678' ? '#445577' : '#345678'
    case 'text':
      return '测试 Alpha'
    case 'number': {
      const delta = step || 1
      if (path[2].endsWith('opacity')) return value === 0.65 ? 0.45 : 0.65
      if (path[2] === 'padding') return value === 0.2 ? 0.1 : 0.2
      return [value + delta, value - delta, min, max].find(
        (n) => Number.isFinite(n) && n !== value && n >= (min ?? -Infinity) && n <= (max ?? Infinity),
      )
    }
  }
}
export function matches(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-7 + 1e-8 * Math.abs(b)
  return isDeepStrictEqual(a, b)
}
export function checkValue(expected, native, agent) {
  assert(matches(native, expected), '原生回读不同 ' + JSON.stringify(native)?.slice(0, 90))
  assert(matches(agent, expected), 'MCP 回读不同 ' + JSON.stringify(agent)?.slice(0, 90))
}
export function unchanged(before, after, paths, linked) {
  const newer = indexByPath(after)
  assert.equal(before.length, after.length)
  for (const f of before) {
    const other = newer.get(pathKey(f.path))
    assert(other, '参数消失 ' + f.path)
    if (matches(other.value, f.value) || paths.some((p) => pathKey(f.path) === pathKey(p) || linked(p, f.path)))
      continue
    assert.fail(
      '无关参数被修改 ' +
        f.path +
        ' ' +
        String(f.value).slice(0, 30) +
        ' → ' +
        String(other.value).slice(0, 30),
    )
  }
}
export async function verifyParameters(s, r, items, { layer = false, fixture, profile, quick, feature }) {
  const batch = layer
    ? (changes) => s.apply([{ op: 'update', layerId: s.meta.layers[0].layerId, changes }])
    : s.change
  const list = items.filter(({ f }) => !feature || feature === f.id)
  if (quick && !feature) {
    const candidates = list
      .filter(({ item }) => ['font-size', 'stroke', 'stroke-width', 'font-weight'].includes(item.path[2]))
      .slice(0, 15)
    requireComplete(candidates.length > 0, '没有可批量测试的属性')
    const changes = candidates.map(({ item }) => ({
      path: item.path,
      value: alternative(item, profile.special),
    }))
    await batch(changes)
    const native = indexByPath(leaves(await s.native(), layer))
    const read = indexByPath(await controls(s, layer ? s.meta.layers[0].layerId : null))
    for (const [i, { path, value }] of changes.entries()) {
      checkValue(value, native.get(pathKey(path)).value, read.get(pathKey(path)).value)
      mark(candidates[i].f, 'batch', 'passed', { path })
    }
    return
  }
  let anchor = s.meta.revision
  for (const [i, { f, leaf, item, variant }] of list.entries()) {
    const path = item.path,
      key = pathKey(path)
    const details = { path, variant }
    await attempt(r, f, 'write', details, async () => {
      if (i) {
        if (s.meta.versions?.includes(anchor)) await s.edit('restore_revision', { revision: anchor })
        else await s.draw(fixture)
        anchor = s.meta.revision
      }
      const deps = profile.prepare(item)
      if (deps.length) await batch(deps)
      const before = await s.native(),
        all = leaves(before, layer)
      const prior = indexByPath(all).get(key)
      const value = alternative({ ...item, value: prior.value }, profile.special)
      requireComplete(value !== undefined && !matches(prior.value, value), '缺少不同的合法测试值 ' + path)
      Object.assign(details, { before: prior.value, target: value, dependencies: deps })
      await batch([{ path, value }])
      const after = await s.native(),
        now = leaves(after, layer)
      details.native = indexByPath(now).get(key)?.value
      const read = await controls(s, layer ? s.meta.layers[0].layerId : null, {
        tab: path[0],
        group: path[1],
        field: path[2],
      })
      details.agent = indexByPath(read).get(key)?.value
      checkValue(value, details.native, details.agent)
      unchanged(all, now, [path], layer ? profile.layerLink : profile.link)
      assert(isDeepStrictEqual(before.data, after.data), '原始数据发生变化')
      if (layer) {
        assert(isDeepStrictEqual(before.layer.layerList, after.layer.layerList), '图层关联发生变化')
        unchanged(
          leaves(before),
          leaves(after),
          [path],
          (_, [tab, group]) => tab === 'canvas' && ['Canvas scale', 'Margin'].includes(group),
        )
      }
    })
  }
}
