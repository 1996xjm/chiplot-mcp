import { search } from '../semantics/resolver.mjs'
import { candidates } from '../session/objects.mjs'

export function joint(chart, queries, targets, objects, offset = 0, limit = 2) {
  const out = { matches: [] }
  for (const [i, q] of queries.entries()) {
    const hits = [...search(chart, q), ...search(chart, q, true)].sort((a, b) => b.score - a.score)
    const relevant = hits.filter((r) => r.score >= hits[0].score - 5)
    if (relevant.length > offset + limit) out.hasMore = true
    for (const r of relevant.slice(offset, offset + limit)) {
      const c = {
        id: r.id,
        ...(queries.length > 1 && { query: i }),
        type: { seq: 'number', check: 'boolean', opt: 'option' }[r.type] ?? r.type,
      }
      if (/font-size|stroke-width/.test(r.path[2])) c.unit = 'pt'
      else if (r.effect === 'geometry') c.unit = 'mm'
      if (targets && r.layer) {
        const rows = objects[r.objectKind]
        Object.assign(c, {
          targetCount: rows.length,
          targets: candidates(rows),
          requiresScope: rows.length > 1,
        })
        if (rows.length > 5) out.hasMore = true
      }
      out.matches.push(c)
      if (Buffer.byteLength(JSON.stringify(out)) > 640) {
        out.matches.pop()
        out.hasMore = true
        return out
      }
    }
  }
  return out
}
