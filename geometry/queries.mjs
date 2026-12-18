import { z } from 'zod'
import { CanvasError } from '../connection.mjs'
const n = z.number(),
  rect = z.object({ x: n, y: n, width: n, height: n }),
  sides = z.object({ left: n, right: n, top: n, bottom: n })
const object = z.object({ kind: z.string().max(40), order: z.int().positive().optional() })
export const measurement = z.object({
  canvas: z.object({ width: n, height: n, margins: sides.optional() }),
  plot: rect.optional(),
  content: rect.optional(),
  freeSpace: sides.optional(),
  objects: z
    .array(
      object.extend({
        visible: z.boolean(),
        bounds: rect.optional(),
        anchor: rect.pick({ x: true, y: true }).optional(),
        count: z.int().optional(),
        movable: z.boolean().optional(),
        angle: n.optional(),
        gap: n.optional(),
        axis: z.enum(['x', 'y']).optional(),
        outside: z.int().optional(),
        sizePt: n.optional(),
      }),
    )
    .max(15050),
  issues: z
    .array(
      z.union([
        object.extend({
          type: z.literal('overflow'),
          side: z.enum(['left', 'top', 'bottom', 'right']),
          distance: n,
        }),
        z.object({
          type: z.literal('overlap'),
          a: object,
          b: object,
          width: n,
          height: n,
          method: z.enum(['bounds', 'polygon']),
        }),
      ]),
    )
    .max(500),
  total: z.int(),
  complete: z.boolean(),
  precision: z.enum(['bounds', 'approximate', 'unavailable']),
  duration: n.optional(),
})
export function geometry(s, { geometry = 'summary', targets, unit = 'mm', offset = 0, limit = 5 } = {}) {
  const { state } = s
  if (!state.sharePreview) throw new CanvasError('SHARING_DISABLED', 'Inspect geometry locally.')
  const g = state.geometry
  if (!g) return { precision: 'unavailable', complete: false }
  const scale = unit === 'px' ? 1 : 25.4 / 96
  function format(item) {
    if (!item) return
    const out = {}
    if (item.order) {
      out.ref = s.objects.layer[item.order - 1]?.ref
      if (!out.ref) throw new CanvasError('TARGET_CHANGED', 'Refresh the current objects.')
    } else if (item.kind) out.ref = item.kind
    for (const [key, v] of Object.entries(item)) {
      if (typeof v === 'object') out[key] = format(v)
      else if (typeof v === 'number' && !['count', 'order', 'angle', 'outside', 'sizePt'].includes(key))
        out[key] = Number((v * scale).toFixed(2))
      else out[key] = v
    }
    return out
  }
  const base = { unit, complete: g.complete, precision: g.precision }
  const match = (o) => !targets || targets.includes(o.ref) || targets.includes(o.kind)
  const objects = g.objects.map(format)
  if (targets?.some((t) => !objects.some((o) => o.ref === t || o.kind === t)))
    throw new CanvasError('TARGET_NOT_FOUND', 'Unknown geometry target.')
  if (geometry === 'summary')
    return {
      ...base,
      canvas: format(g.canvas),
      plot: format(g.plot),
      content: format(g.content),
      freeSpace: format(g.freeSpace),
      issueCount: g.total,
    }
  const items =
    geometry === 'objects'
      ? objects.filter(match)
      : g.issues.map(format).filter((o) => (o.a ? match(o.a) || match(o.b) : match(o)))
  const total = geometry === 'issues' && !targets ? g.total : items.length
  return {
    ...base,
    [geometry]: items.slice(offset, offset + limit),
    total,
    ...(offset + limit < items.length && { hasMore: true }),
    ...(geometry === 'issues' && g.total > g.issues.length && { measured: g.issues.length }),
  }
}
