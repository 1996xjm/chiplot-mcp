// Compile policy alongside each native binding, including advanced path access.
export function policy({ id, layer, path: [tab, group, key] }) {
  const objectKind = layer ? (tab === 'legend' ? 'legend' : 'layer') : id.split('.')[0]
  const effect = /^canvas\.(width|height|margin\.(left|right|top|bottom))$/.test(id)
    ? 'geometry'
    : /^(x|y|dx|dy|offset|position|position-type)$/i.test(key) ||
        group === 'Position' ||
        /\.(offset|dx|dy|x|y)$/.test(id)
      ? 'position'
      : group === 'Orientation'
        ? 'orientation'
        : key === 'switch'
          ? 'visibility'
          : /break|logarithm|min-value|max-value/i.test(group + ' ' + key)
            ? 'scientificConstraint'
            : 'appearance'
  return {
    objectKind,
    effect,
    scopePolicy: layer ? 'explicitWhenMultiple' : 'unique',
    ...(layer && { ownerKind: 'layer' }),
  }
}
