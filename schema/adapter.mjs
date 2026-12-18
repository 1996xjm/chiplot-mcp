import { geometry } from '../geometry/queries.mjs'
const removed = {
  scopeText: 'target, targets or select',
  fromScopeText: 'from',
  intentText: 'explicit layout controls',
  clarificationId: 'ask in chat and supply targets',
}
function upgrade(obj) {
  if (!obj || typeof obj !== 'object') return
  for (const [key, next] of Object.entries(removed))
    if (Object.hasOwn(obj, key))
      throw new CanvasError('SCHEMA_UPGRADE_REQUIRED', key + ' removed in 0.4.13. Use ' + next + '.')
  for (const key of ['changes', 'operations', 'layers', 'tables', 'placements'])
    if (Array.isArray(obj[key])) obj[key].forEach(upgrade)
  if (obj.source) upgrade(obj.source)
}
import { protect } from '../guard/boundaries.mjs'
import { context, remember } from '../session/context.mjs'
import { delta } from '../session/objects.mjs'
import { joint } from './search.mjs'
import { z } from 'zod'
import { schemas } from './public.mjs'
import { compile, dictionary, search } from '../semantics/resolver.mjs'
import { guide, nativeDirectory, preset } from '../registry/directory.mjs'
import { capabilities } from '../session/revisions.mjs'
import { CanvasError } from '../connection.mjs'
import { chartSpec, directoryIndex } from '../charts.mjs'
import pkg from '../package.json' with { type: 'json' }

const text = (value) => ({ type: 'text', text: JSON.stringify(value) })
const result = (value, structuredContent) => ({ content: [text(value)], structuredContent })
const controls = ['get_controls', 'manage_layers']
function queryPage(page, chart, layer, q) {
  const rules = dictionary(chart).filter((r) => r.layer === layer && !r.role)
  const actual = page.controls.map((c) => {
    const rule = rules.find((r) =>
      r.path.every((p, i) => p === c.path[i] || (p === '{category}' && c.path[i] !== 'switch')),
    )
    return { ...c, id: rule?.id, ...(rule?.path[2] === '{category}' && { key: c.path[2] }) }
  })
  if (!q) return { ...page, controls: actual }
  const orientation = actual.find((c) => c.id === 'bar.orientation')?.value
  const found = search(chart, q, layer)
  const matches = found
    .filter((r) => found[0].score < 100 || r.score >= 100)
    .flatMap((r) => {
      const current =
        r.role && orientation
          ? r.id.replace(
              'axis.' + r.role + '.',
              (r.role === 'value') === (orientation === 'horizontal') ? 'axis.x.' : 'axis.y.',
            )
          : r.id
      const c = actual.find((c) => c.id === current || (!r.role && c.path.every((p, i) => p === r.path[i])))
      return c ? [{ ...c, id: r.id }] : []
    })
  const items = (
    matches.length
      ? matches
      : found.length
        ? actual.filter((c) => c.path.some((p) => p.toLowerCase().includes(q.toLowerCase())))
        : actual
  ).slice(0, 5)
  return {
    matches: items.map(({ id, key, value, unit, mode }) => ({
      id,
      key,
      unit,
      mode,
      ...(typeof value === 'number' ||
      typeof value === 'boolean' ||
      (typeof value === 'string' && value.length <= 30)
        ? { value }
        : {}),
    })),
    ...(items.length > 1 && { ambiguous: true }),
  }
}
export function prepare(name, input, s, state) {
  s.sync(state)
  upgrade(input)
  const args = structuredClone(input)
  const spec = schemas[name]
  if ('connectionId' in args || 'baseRevision' in args || 'includeGuide' in args)
    throw Error('0.4.13 requires base. Reload MCP tools and get_canvas.')
  for (const key of Object.keys(args))
    if (!Object.hasOwn(spec.properties, key)) throw Error('Unexpected field ' + key)
  const { base } = args
  const features = capabilities(state)
  const requireFeature = (k) => {
    if (!features.includes(k))
      throw new CanvasError('UNSUPPORTED_CAPABILITY', 'Refresh the editor and MCP for ' + k)
  }
  const type = state.chartType
  if (name === 'open_canvas' && typeof args.chartType === 'string') {
    try {
      directoryIndex.resolve(args.chartType)
    } catch (error) {
      if (error.code !== 'CHART_NOT_FOUND') throw error
      const { charts } = nativeDirectory({ search: args.chartType, limit: 5 })
      if (charts.length && charts.every((c) => !['verified', 'partial'].includes(c.status)))
        throw Object.assign(
          new CanvasError('UNSUPPORTED_CAPABILITY', 'This native chart is not enabled for MCP.'),
          { candidates: charts },
        )
      if (charts.length) error.candidates = charts
      throw error
    }
  }
  const before = new Set(s.active.keys())
  let searchTerm
  if (
    spec.required?.includes('base') ||
    base !== undefined ||
    (name === 'manage_layers' && ['validate', 'apply'].includes(args.action))
  ) {
    if (!state.connected) throw new CanvasError('CANVAS_DISCONNECTED', 'Connect a canvas first.')
    if (!base) throw Error('Supply the current base from get_canvas.')
    Object.assign(args, s.stamp(base))
    delete args.base
  }
  if (name === 'get_canvas') {
    if (args.geometry) requireFeature(args.geometry === 'issues' ? 'geometryIssues' : 'graphicGeometry')
    const { waitMs } = z
      .strictObject({
        detail: z.enum(['minimal', 'standard', 'full']).optional(),
        context: z.boolean().optional(),
        geometry: z.enum(['summary', 'objects', 'issues']).optional(),
        unit: z.enum(['px', 'mm']).optional(),
        targets: z.array(z.string().min(1).max(100)).min(1).max(64).optional(),
        offset: z.int().nonnegative().optional(),
        limit: z.int().min(1).max(100).optional(),
        waitMs: z.int().min(0).max(10000).optional(),
      })
      .parse(args)
    return { args: { waitMs } }
  }
  if (name === 'list_chart_types') {
    if (args.inventory !== undefined) z.boolean().parse(args.inventory)
    delete args.inventory
  }
  if (
    name === 'manage_layers' &&
    ['apply', 'validate'].includes(args.action) &&
    args.operations?.some((x) =>
      ['add_table', 'refresh_table', 'replace_table', 'delete_table', 'rebind'].includes(x.op),
    )
  )
    requireFeature('dataManagement')
  if (name === 'draw_chart') {
    if (args.mode && args.mode !== 'draw') requireFeature('dataManagement')
    args.chartType ??= type
    if (directoryIndex.resolve(args.chartType) !== type) throw Error('Wrong chart for connected canvas.')
    if (preset(args.chartType) && (args.mode ?? 'draw') === 'draw' && !args.drawingFile)
      args.changes = [...(args.changes ?? []), { id: 'bar.orientation', value: preset(args.chartType) }]
  }
  if (name === 'get_controls' && args.geometry !== undefined) {
    if (z.boolean().parse(args.geometry)) {
      requireFeature('graphicGeometry')
      args.includeTargets = true
    }
    delete args.geometry
  }
  if (name === 'get_controls' && (args.queries !== undefined || args.includeTargets !== undefined)) {
    requireFeature('batchControlQuery')
    if (args.detail !== undefined) z.literal('compact').parse(args.detail)
    if (args.includeTargets !== undefined) z.boolean().parse(args.includeTargets)
    if (args.queries !== undefined && args.search !== undefined) throw Error('Use queries or search.')
    if (args.chartType && directoryIndex.resolve(args.chartType) !== type) throw Error('Wrong chart.')
    if (args.tab || args.group || args.field || args.detail === 'full')
      throw Error('Use a single search for native detail.')
    if (args.includeTargets && !state.sharePreview)
      throw new CanvasError('TARGET_CHANGED', 'Inspect targets locally.')
    const queries = z
      .array(z.string().trim().min(1).max(100))
      .min(1)
      .max(8)
      .parse(args.queries ?? [args.search])
    const page = joint(
      type,
      queries,
      args.includeTargets,
      s.objects,
      z
        .int()
        .nonnegative()
        .parse(args.offset ?? 0),
      Math.min(
        5,
        z
          .int()
          .min(1)
          .max(200)
          .parse(args.limit ?? (queries.length === 1 ? 5 : 2)),
      ),
    )
    if (input.geometry) {
      const found = geometry(s, { geometry: 'objects', limit: 100 })
      const objects = found.objects?.filter((o) =>
        page.matches.some((m) => m.id?.replace(/^layer[.]/, '').startsWith(o.kind)),
      )
      page.geometry = { ...found, objects, total: objects?.length }
      for (const m of page.matches) {
        if (/^layer[.]legend[.]position[.][xy]$/.test(m.id)) {
          const axis = m.id.at(-1)
          Object.assign(m, {
            unit: 'mm',
            origin: 'canvas.topLeft',
            operations: ['set', 'add', 'multiply', 'step'],
          })
          for (const t of m.targets ?? [])
            t.value = objects?.find((o) => o.ref === t.ref && o.kind === 'legend')?.anchor?.[axis]
        }
      }
    }
    return { args: {}, local: result(page, { base: s.base, revision: state.revision }) }
  }
  const editing =
    name === 'draw_chart' ||
    name === 'update_controls' ||
    (name === 'manage_layers' && ['apply', 'validate'].includes(args.action))
  const guard = editing ? protect(name, args, s, features) : {}
  if (name === 'update_controls' && !args.changes?.length && !args.placements?.length)
    throw Error('Supply changes or placements.')
  if (args.placements)
    args.placements = args.placements.map(({ target, ...p }) => ({ ...p, layerId: s.expand(target, 'L') }))
  function expand(obj, k, kind) {
    if (obj?.[k] !== undefined && features.includes('stableReferences')) obj[k] = s.expand(obj[k], kind)
  }
  expand(args, 'sourceId', 'S')
  expand(args, 'layerId', 'L')
  expand(args, 'tableId', 'T')
  for (const t of args.tables ?? []) expand(t, 'targetTableId', 'T')
  function convert(changes, layer) {
    const relative = changes.some((c) => c.op && c.op !== 'set')
    const targets = changes.some((c) => c.target || c.targets)
    if (relative) requireFeature('relativeChanges')
    if (targets || (args.mode && args.mode !== 'draw')) requireFeature('compoundEdit')
    if (changes.some((c) => c.id)) requireFeature('semanticControls')
    if ((relative || targets) && args.onConflict === 'retry_latest')
      throw Error('Relative or compound edits cannot retry.')
    if ((targets || changes.some((c) => c.key || c.from)) && !state.sharePreview)
      throw Error('Sharing is off.')
    if (args.mode?.startsWith('validate')) throw Error('Preflight data separately.')
    if (layer && changes.some((c) => c.target || c.targets || c.op || c.from))
      throw Error('Use update_controls for relative edits.')
    return compile(type, changes, s, layer)
  }
  for (const op of args.operations ?? args.layers ?? []) {
    expand(op, 'layerId', 'L')
    expand(op, 'tableId', 'T')
    expand(op.source, 'tableId', 'T')
    if (op.changes) op.changes = convert(op.changes, true)
  }
  if (args.changes) args.changes = convert(args.changes, false)
  if (args.placements) {
    const seen = new Set(
      (args.changes ?? [])
        .filter((c) => c.path[0] === 'legend' && c.path[1] === 'Position')
        .map((c) => c.layerId + c.path[2]),
    )
    for (const p of args.placements)
      for (const k of ['x', 'y'])
        if (p[k] !== undefined) {
          if (seen.has(p.layerId + k)) throw Error('Duplicate legend coordinate.')
          seen.add(p.layerId + k)
        }
  }
  if (
    controls.includes(name) &&
    (name === 'get_controls' || args.action === 'describe') &&
    args.search &&
    args.detail !== 'full' &&
    features.includes('semanticControls')
  ) {
    searchTerm = z.string().trim().min(1).max(100).parse(args.search)
    const [top] = search(type, searchTerm, name === 'manage_layers')
    if (top) {
      delete args.search
      if (top.score >= 100 && !top.role && !top.path.includes('{category}')) {
        args.tab ??= top.path[0]
        args.group ??= top.path[1]
        args.field ??= top.path[2]
      }
    }
    args.limit = 200
  }
  // Native layer UUIDs change at commit. Applied edits refer to the request's UUIDs.
  const targets = new Map([...s.active].map(([ref, id]) => [id, ref]))
  return { args, before, searchTerm, targets, ...guard }
}
export function respond(name, input, ctx, res, s, state) {
  const { args, before, searchTerm } = ctx
  const meta = res.structuredContent ?? {}
  if (name === 'open_canvas' && input.chartType && preset(input.chartType)) {
    const changes = [{ id: 'bar.orientation', value: preset(input.chartType) }]
    if (!state.connected) return { ...res, structuredContent: { preset: changes } }
    meta.preset = changes
  }
  if (name === 'list_chart_types') {
    if (input.inventory) return result(nativeDirectory(input))
    if (input.search && JSON.parse(res.content[0].text).total === 0) return result(nativeDirectory(input))
    return res
  }
  if (!state.connected) {
    if (name === 'get_canvas')
      return result(input.detail === 'full' ? meta : { connected: false }, { connected: false })
    if (name === 'describe_chart' && input.detail !== 'full')
      return result(guide(chartSpec(directoryIndex.resolve(input.chartType ?? 'barPlot'))))
    return res
  }
  s.sync(state)
  const features = capabilities(state)
  const stamp = { base: s.base, revision: state.revision }
  const small = { ...stamp, connected: true, chartType: state.chartType, sharePreview: state.sharePreview }
  if (name === 'open_canvas' || name === 'get_canvas') {
    const detail = name === 'open_canvas' ? 'standard' : (input.detail ?? 'minimal')
    const data = { ...small, ...(meta.preset && { preset: meta.preset }) }
    if (detail !== 'minimal') {
      Object.assign(data, {
        features,
        guide: guide(chartSpec(state.chartType), features),
        mcpVersion: pkg.version,
        webVersion: state.webVersion,
        protocol: 3,
        schemaVersion: 4,
        semanticVersion: 3,
        registryVersion: state.registryVersion,
      })
      if (detail === 'full') {
        const { objectRefs, connectionId, geometry: bounds, history, operations, ...diagnostics } = meta
        if (state.sharePreview && features.includes('historySummary'))
          data.history = state.history?.map(({ tokens, ...v }) => ({
            ...v,
            ...(tokens?.length && { targets: tokens.map((t) => s.ref('L', t)) }),
          }))
        data.diagnostics = diagnostics
      }
    }
    if (detail !== 'minimal' && features.includes('dataManagement'))
      data.sources = state.dataManagement.sources
    if (detail !== 'minimal' && meta.fileAccess) data.fileAccess = meta.fileAccess
    if (input.geometry) data.geometry = geometry(s, input)
    if (state.outcome) data.operation = state.outcome
    if (input.context && state.sharePreview) data.context = context(s)
    return { content: [], structuredContent: data }
  }
  if (name === 'describe_chart' && input.detail !== 'full') {
    const t = input.chartType ? directoryIndex.resolve(input.chartType) : state.chartType
    return result(guide(chartSpec(t), t === state.chartType ? features : undefined), stamp)
  }
  if (name === 'inspect_table')
    return res.structuredContent ? { ...res, structuredContent: s.output(res.structuredContent) } : res
  if ((controls.includes(name) && input.action !== 'apply') || name === 'describe_chart') {
    const { connectionId, revision, versions, ...page } = JSON.parse(res.content[0].text)
    const body =
      controls.includes(name) && Array.isArray(page.controls) && features.includes('semanticControls')
        ? queryPage(page, state.chartType, name === 'manage_layers', searchTerm)
        : page
    if (
      name === 'describe_chart' &&
      page.chartType === state.chartType &&
      !features.includes('graphicGeometry')
    ) {
      delete body.geometry
      delete body.policies
    }
    return result(s.output(body), { ...stamp, ...(meta.sources && { sources: meta.sources }) })
  }
  const data = { ...stamp }
  const changed = meta.revision !== args.baseRevision
  if (state.sharePreview) {
    for (const k of [
      'previewPath',
      'fileRef',
      'dataChanges',
      'applied',
      'files',
      'valid',
      'issues',
      'code',
      'validationId',
    ])
      if (meta[k] !== undefined) data[k] = meta[k]
    if (data.applied)
      data.applied = data.applied.map((item) =>
        item.layerId && ctx.targets.has(item.layerId)
          ? { ...item, layerId: ctx.targets.get(item.layerId) }
          : item,
      )
    if (meta.sources?.length) data.sources = meta.sources
    if (
      meta.summary?.dropped ||
      meta.summary?.added ||
      meta.summary?.duplicates ||
      meta.summary?.generatedIds
    )
      data.summary = meta.summary
    for (const k of ['layers', 'tables']) {
      const id = k === 'layers' ? 'layerId' : 'tableId'
      const added = meta[k]?.filter((obj) => !before?.has(s.short(obj[id])))
      if (added?.length) {
        data[k] = added.slice(0, 5)
        if (added.length > 5) {
          data.hasMore = true
          data[k + 'Total'] = added.length
        }
      }
    }
    const removed = [...(before ?? [])].filter((id) => !s.active.has(id))
    if (removed.length) {
      data.removed = removed.slice(0, 20)
      if (removed.some((r) => r.startsWith('L'))) data.order = s.objects.layer.slice(0, 20).map((o) => o.ref)
      if (removed.length > 20 || s.objects.layer.length > 20) data.hasMore = true
    }
    if (ctx.objects) Object.assign(data, delta(ctx.objects.layer, s.objects.layer))
    for (const l of data.layers ?? [])
      l.order = s.objects.layer.find((o) => o.ref === s.short(l.layerId))?.order
    if (meta.hasMoreLayers || meta.hasMoreTables) data.hasMore = true
    if (changed && ['update_controls', 'draw_chart', 'manage_layers', 'restore_revision'].includes(name)) {
      if (state.geometry?.total && features.includes('geometryIssues') && !data.issues?.length) {
        const { issues, total, hasMore } = geometry(s, { geometry: 'issues', limit: 1 })
        const [issue] = issues
        data.issues = [
          issue.type === 'overflow'
            ? { type: issue.type, ref: issue.ref, kind: issue.kind, side: issue.side, mm: issue.distance }
            : { type: issue.type, a: issue.a.ref, b: issue.b.ref, kind: issue.a.kind },
        ]
        if (hasMore) data.issueCount = total
      }
      const edits = args.placements
        ? [...(args.changes ?? []), ...args.placements]
        : (args.changes ??
          (args.operations ?? []).flatMap((op) =>
            op.layerId && op.op !== 'delete'
              ? (op.changes ?? [{}]).map((c) => ({ ...c, layerId: op.layerId }))
              : [],
          ))
      remember(
        s,
        ctx,
        edits,
        name === 'restore_revision' || (name === 'draw_chart' && (!args.mode || args.mode === 'draw')),
      )
      const values = edits.filter((c) => c.path && c.path[2] !== 'switch')
      const c =
        values.length === 1 &&
        edits.every(
          (x) =>
            x.layerId === values[0].layerId &&
            x.path?.[0] === values[0].path[0] &&
            x.path[1] === values[0].path[1],
        )
          ? values[0]
          : null
      s.last =
        ['update_controls', 'manage_layers'].includes(name) &&
        !args.placements &&
        c?.id &&
        (!c.layerId || s.active.has(ctx.targets.get(c.layerId))) &&
        !edits.some((x) => x.path?.[1] === 'Custom color' || x.path?.[1] === 'Bar color') &&
        c.id !== 'last'
          ? { at: Date.now(), control: { id: c.id, target: ctx.targets.get(c.layerId) } }
          : undefined
    }
  } else data.sharePreview = false
  if (meta.changed === false || (!changed && name === 'update_controls')) data.changed = false
  let content = state.sharePreview ? res.content : res.content.filter((c) => c.type !== 'image')
  const png = content.find((c) => c.type === 'image')
  if (meta.reused && s.preview) {
    s.preview.revision = state.revision
    data.reused = true
  }
  if (png && state.sharePreview) {
    if (name !== 'get_preview' && s.preview?.png === png.data) {
      content = []
      data.previewPath = s.preview.path
      data.reused = true
    } else s.preview = { png: png.data, path: data.previewPath, revision: state.revision }
  }
  if (name === 'draw_chart' && args.mode?.startsWith('validate'))
    return result(s.output({ ...meta, connectionId: undefined, versions: undefined }), stamp)
  if (['export_figure', 'save_json', 'create_layout'].includes(name)) data.sharePreview = state.sharePreview
  return { content, structuredContent: s.output(data) }
}
