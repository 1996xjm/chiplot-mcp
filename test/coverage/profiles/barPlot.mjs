import { set, orientation } from '../fixtures/bar.mjs'

export function prepare({ path: [tab, g, k], enabledBy = [] }) {
  const changes = enabledBy.map((path) => ({ path, value: true }))
  if (tab === 'xAxis' && g === 'Tick' && ['min-value', 'max-value', 'tickValues', 'tickFormat'].includes(k))
    changes.push(orientation('horizontal'))
  if (g === 'Axis break') {
    changes.push(set(tab, g, 'start', 2), set(tab, g, 'end', 6))
  }
  if (tab === 'yAxis' && k === 'scale-type') changes.push(set(tab, 'Tick', 'min-value', 1))
  if (g === 'Pattern style') changes.push(set('bar', 'Pattern type', 'pattern', 'hlines'))
  if (tab === 'right title') changes.push(set('canvas', 'Margin', 'right', 45))
  if (tab === 'title') changes.push(set('canvas', 'Margin', 'top', 40))
  return changes
}
export function link([t, g, k], [tab, group, field]) {
  if (t === 'yAxis' && k === 'position-type')
    return tab === t && group === 'Text style' && field === 'text-anchor'
  if (g === 'Orientation') return group === 'Grid' && field === 'switch'
  if (t === 'bar' && ['Bar color', 'Pure color', 'Color set'].includes(g))
    return tab === 'bar' && (group === 'Bar color' || (group === 'Pure color' && field === 'switch'))
  if (g === 'Title text' && k === 'text')
    return (tab === t && group === 'Title' && field === 'switch') || (group === 'Margin' && field === 'top')
  if (g === 'Global font style') return group === g && field === 'switch'
  return false
}
export function layerLink([t, g, k], [tab, group, field]) {
  if (
    t === 'block' &&
    g === 'text' &&
    k === 'switch' &&
    group === 'text' &&
    ['x', 'y', 'text-anchor', 'rotate'].includes(field)
  )
    return true
  if (t === 'color') return tab === 'color' && ['Custom color', 'Color category'].includes(group)
  return (
    (group === 'Position' || (group === 'block' && ['x', 'y'].includes(field))) &&
    ['block', 'legend'].includes(t)
  )
}
export function special([t, g, k]) {
  if (g === 'Axis break') return { start: 3, end: 7, gap: 8, weights: [1, 2], intervals: [[11, 15]] }[k]
  if (g === 'Tick') return { 'min-value': 1, 'max-value': 40, tickFormat: '.2f', tickValues: '1,10,20,40' }[k]
  if (k === 'value-format') return '.2f'
  if (k === 'fileName') return 'sample'
}

export const knownDefects = []
