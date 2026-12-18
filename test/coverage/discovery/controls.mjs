import assert from 'node:assert/strict'
import { indexByPath } from '../inventory/controls.mjs'
export async function controls(s, layerId, filters = {}) {
  const all = []
  const { connectionId, revision } = s.meta
  let total,
    offset = 0
  do {
    const q = { detail: 'full', offset, limit: 200, ...filters }
    const page = layerId
      ? await s.get('manage_layers', { action: 'describe', layerId, ...q })
      : await s.get('get_controls', q)
    total ??= page.total
    assert(
      page.revision === revision && page.connectionId === connectionId && total === page.total,
      '分页期间连接或版本变化',
    )
    all.push(...page.controls)
    offset = page.nextOffset
    if (offset != null) assert(offset === all.length && page.controls.length && offset < total, '分页游标异常')
  } while (offset != null)
  assert(all.length === total && indexByPath(all).size === total, '控件分页不完整或重复')
  return all
}
