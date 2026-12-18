import { candidates } from './objects.mjs'


const ttl = 600_000
export function history(s, now = Date.now()) {
  return (s.history ?? []).filter((h) => now - h.at < ttl).slice(-12)
}
export function remember(s, ctx, edits, reset = false) {
  if (reset) {
    s.last = undefined
    s.history = []
    return
  }
  const selection = [...new Set(edits.map((c) => ctx.targets.get(c.layerId)).filter(Boolean))]
  const properties = [...new Set(edits.map((c) => c.id).filter(Boolean))]
  const byProperty = Object.create(null)
  for (const id of properties) {
    const refs = new Set(edits.filter((c) => c.id === id).map((c) => ctx.targets.get(c.layerId) ?? 'main'))
    if (refs.size === 1) byProperty[id] = [...refs][0]
  }
  const row = {
    at: Date.now(),
    selection,
    lastObject: selection.length === 1 ? selection[0] : undefined,
    order: ctx.objects.layer.map((o) => o.ref),
    properties,
    byProperty,
  }
  s.history = [...ctx.history, row].slice(-12)
}
export function context(s) {
  const recentByProperty = {}
  const rows = history(s)
  for (const row of rows)
    for (const id of row.properties)
      if (row.byProperty[id] === 'main' || s.active.has(row.byProperty[id]))
        recentByProperty[id] = row.byProperty[id]
  const last = rows.at(-1)
  return {
    last: s.recent(),
    refs: [...s.active.keys()].slice(0, 24),
    ...(s.active.size > 24 && { hasMore: true }),
    lastObject: last?.lastObject,
    lastSelection: last?.selection,
    recentByProperty,
    layers: s.objects.layer
      .slice(0, 5)
      .map(({ ref, order, name, visible }) => ({ ref, order, name, visible })),
    total: s.objects.layer.length,
  }
}
