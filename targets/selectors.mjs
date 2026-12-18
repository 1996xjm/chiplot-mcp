import { z } from 'zod'
import { CanvasError } from '../connection.mjs'
export function fail(code, message = 'Check the current targets.') {
  throw new CanvasError(code, message)
}
const ref = z.string().min(1).max(80)
const unique = (a) => new Set(a).size === a.length
const refs = z.array(ref).min(1).max(2500).refine(unique)
const selection = z
  .strictObject({
    all: z.literal(true).optional(),
    order: z.array(z.int().positive()).min(1).max(2500).refine(unique).optional(),
    visible: z.boolean().optional(),
    exclude: refs.optional(),
    count: z.int().positive().optional(),
  })
  .refine((v) => !!v.all !== !!v.order)

export function select(rows, { target, targets, select } = {}) {
  if ([target, targets, select].filter((v) => v !== undefined).length > 1) fail('TARGET_SCOPE_CONFLICT')
  const available = new Map(rows.map((r) => [r.ref, r]))
  if (available.size !== rows.length) fail('TARGET_CHANGED')
  if (target !== undefined || targets !== undefined) {
    const input = refs.safeParse(target !== undefined ? [target] : targets)
    if (!input.success) fail('TARGET_SCOPE_CONFLICT')
    if (input.data.some((id) => !available.has(id))) fail('REFERENCE_EXPIRED')
    return input.data
  }
  if (!rows.length) fail('TARGET_NOT_FOUND')
  if (select === undefined) {
    if (rows.length !== 1) fail('TARGET_AMBIGUOUS', 'Choose target, targets or an explicit selection.')
    return [rows[0].ref]
  }
  const parsed = selection.safeParse(select)
  if (!parsed.success) fail('TARGET_SCOPE_CONFLICT')
  const { order, visible, count, exclude = [] } = parsed.data
  const picked = order ? order.map((i) => rows[i - 1]) : rows
  if (picked.some((o) => !o)) fail('TARGET_NOT_FOUND')
  const matches = picked.filter((o) => visible === undefined || o.visible === visible)
  const ids = new Set(matches.map((o) => o.ref))
  for (const id of exclude) if (!ids.delete(id)) fail('TARGET_SCOPE_CONFLICT')
  if (count !== undefined && ids.size !== count) fail('TARGET_COUNT_MISMATCH')
  if (!ids.size) fail('TARGET_NOT_FOUND')
  return [...ids]
}
