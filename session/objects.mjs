// Resolve identities independently of current native order. Do not retain rows or file paths.
export function directory(s) {
  const { objectRefs: r, sharePreview } = s.state
  const result = { layer: [], legend: [], table: [], source: [] }
  if (!sharePreview || !r) return result
  if (r.layers && r.details?.length === r.layers.length)
    r.layers.forEach(([id], i) => {
      const { name, visible, legend, kind } = r.details[i]
      const item = { ref: s.short(id), order: i + 1, name, visible, kind }
      result.layer.push(item)
      result.legend.push({
        ...item,
        kind: 'legend',
        owner: item.ref,
        visible: visible && legend,
        shown: legend,
      })
    })
  if (r.tables && r.tableDetails?.length === r.tables.length)
    r.tables.forEach(([id], i) => {
      const { sourceId, name, role, refreshable } = r.tableDetails[i]
      const source = sourceId && s.ref('S', sourceId)
      result.table.push({ ref: s.short(id), name, order: i + 1, role, refreshable, source })
      if (source) {
        let obj = result.source.find((o) => o.ref === source)
        if (!obj)
          result.source.push(
            (obj = { ref: source, name, order: result.source.length + 1, aliases: [], refreshable }),
          )
        obj.aliases.push(name)
      }
    })
  return result
}
export function candidates(rows, max = 5) {
  return rows
    .slice(0, max)
    .map(({ ref, name, order }) => ({ ref, name: [...name].slice(0, 12).join(''), order }))
}
export function delta(prior, current) {
  const updated = current
    .filter((o) => {
      const prev = prior.find((p) => o.ref === p.ref)
      return prev && (prev.visible !== o.visible || prev.name !== o.name)
    })
    .map(({ ref, name, visible, order }) => ({ ref, name, visible, order }))
  return updated.length > 5 ? { hasMore: true, total: updated.length } : updated.length ? { updated } : {}
}
