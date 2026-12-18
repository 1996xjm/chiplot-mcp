import assert from 'node:assert/strict'
export const pathKey = (path) => JSON.stringify(path)
export function statOf(state, index = 0) {
  const row = state.layer.layerList[index]
  return state.layer.layerStatistic[row.layerType][row.layerStatisticIndex]
}

// The native tree, including unsupported leaves, is the denominator.
export function leaves(state, layer = false) {
  const stat = layer ? statOf(state) : null
  const tree = layer ? stat.controlData : state.figure
  const result = []
  for (const [tab, groups] of Object.entries(tree))
    for (const [group, fields] of Object.entries(groups))
      for (const [field, v] of Object.entries(fields)) {
        if (!v || typeof v !== 'object') continue
        const { type = 'unknown', optionList: options, optionValues, min, max, scaleStep: step, event } = v
        const index = optionValues ? optionValues.indexOf(v.value) : v.value
        const value = type === 'opt' ? options?.[index] : v.value
        const path = [tab, group, field]
        const palette =
          event === 'chooseColor' && (layer ? stat.categoryColorList : state.style.currentColorList)
        result.push({
          path,
          type: palette ? 'palette' : type,
          event,
          options: v.anchorMode ? ["auto", ...options] : options,
          optionValues,
          min,
          max,
          step,
          value: palette || value,
          disabled: v.disabled,
          hidden: !!v.hidden || v.isDisplay === false,
          visibleWhen: v.visibleWhen,
          literalUnit: v.literalUnit,
          depends: field !== 'switch' && fields.switch?.type === 'check' ? [tab, group, 'switch'] : undefined,
        })
      }
  if (stat?.legendDragData)
    for (const key of ['x', 'y'])
      result.push({ type: 'seq', path: ['legend', 'Position', key], value: stat.legendDragData[key] })
  if (!layer) {
    const listed = new Set(
      state.list.flatMap(([t, groups]) => groups.flatMap(([g, keys]) => keys.map((k) => pathKey([t, g, k])))),
    )
    for (const f of result) assert(listed.has(pathKey(f.path)), '控件列表不完整 ' + f.path)
  }
  assert(result.length, '原生控件树为空')
  return result
}
export const indexByPath = (items) => new Map(items.map((f) => [pathKey(f.path), f]))
export const types = {
  check: 'boolean',
  seq: 'number',
  intervals: 'intervals',
  weights: 'weights',
  text: 'text',
  color: 'color',
  palette: 'palette',
  opt: 'option',
}
export function signature(f) {
  const {
    type,
    options,
    optionValues,
    min,
    max,
    step,
    event,
    depends,
    hidden,
    disabled,
    visibleWhen,
    literalUnit,
  } = f
  return {
    type,
    options,
    optionValues,
    min,
    max,
    step,
    event,
    depends,
    hidden,
    disabled,
    visibleWhen,
    literalUnit,
  }
}
export function family(path) {
  const [tab, g, k] = path
  return k !== 'switch' && ['Bar color', 'Custom color', 'Pie color'].includes(g)
    ? [tab, g, '{category}']
    : path
}
export function featureId(scope, path) {
  const [tab, g, k] = family(path)
  if (scope === 'main') {
    if (tab === 'bar' && g === 'Orientation' && k === 'type') return 'main.bar.orientation'
    if (tab === 'bar' && g === 'Pure color' && k === 'fill') return 'main.bar.fill'
    if (tab === 'canvas' && g === 'Canvas scale') return 'main.canvas.' + k
  }
  return (
    scope +
    '.' +
    [tab, g, k]
      .map((x) => x.replace(/[^\p{L}\p{N}{}_-]/gu, (c) => '_' + c.codePointAt(0).toString(16)))
      .join('.')
  )
}
