import { existsSync } from 'node:fs'
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { Session } from './session/revisions.mjs'
import { prepare, respond } from './schema/adapter.mjs'
import { schemas } from './schema/public.mjs'
import { Sources } from './data-management/sources.mjs'
import { updateFields, updateData, management } from './data-management/operations.mjs'
import { dataOps } from './layers.mjs'
import { fileSource } from './file-access/input.mjs'
import { FileError } from './file-access/errors.mjs'
import { FileSession } from './file-access/permissions.mjs'
import { dialogs, hasPicker } from './file-access/dialogs.mjs'
import { locations } from './file-access/downloads.mjs'
import { destination, destinationInput } from './file-access/output.mjs'
import { createBatch, validateExport, availableFormats, exportInput, ExportError } from './figure-export.mjs'
import { execFile } from 'node:child_process'
import { parseArgs, promisify } from 'node:util'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { globalInstructions, toolPrompts, parameterPrompts } from './prompts.mjs'
import pkg from './package.json' with { type: 'json' }
import {
  directoryIndex,
  quickGuide,
  ChartError,
  layerSpecs,
  charts,
  chartDescription,
  chartSpec,
  chartType,
  chartUrl,
} from './charts.mjs'
import { startDiscovery } from './discovery.mjs'
import { CanvasError, createConnection } from './connection.mjs'
import { controlPage, compactPage, changes, drawChanges, controlQuery, handle } from './controls.mjs'
import { previewAttachment, saveDrawing } from './files.mjs'
import {
  layerPage,
  layerSummary,
  drawLayers,
  layerInputs,
  requireLayers,
  checkAction,
  checkLayerSources,
} from './layers.mjs'
import { packInput, tableInputs, sheet } from './tables.mjs'

export async function start(adapter = { prepare, respond }) {
  if (process.argv.slice(2).some((arg) => /^--(input|output)-dir(=|$)/.test(arg))) {
    console.error(
      'ChiPlot MCP 0.4.9 removed --input-dir and --output-dir. Remove both flags and their values. Local table paths are now readable without confirmation.',
    )
    process.exit(1)
  }
  const { values } = parseArgs({
    options: {
      site: { type: 'string', default: 'https://chiplot.online' },
      'text-results': { type: 'boolean' },
      manual: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) {
    console.log('chiplot-mcp [--text-results] [--manual] [--site http://127.0.0.1:4173]')
    process.exit(0)
  }
  const origin = values.site
  if (
    origin !== 'https://chiplot.online' &&
    (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin) || new URL(origin).origin !== origin)
  ) {
    throw new Error('--site must be https://chiplot.online or an HTTP loopback origin with a port.')
  }

  const canvas = await createConnection(origin)
  const discovery = await startDiscovery(origin, canvas)
  // The SDK rejects malformed tool arguments before invoking the registered handler.
  class ChiPlotServer extends McpServer {
    createToolError(message) {
      return {
        ...super.createToolError(message),
        structuredContent: {
          code:
            message.includes('export_figure') && /"format"/.test(message)
              ? 'EXPORT_FORMAT_UNSUPPORTED'
              : message.includes('export_figure') && /"dpi"|"scale"/.test(message)
                ? 'EXPORT_RESOLUTION_INVALID'
                : 'VALIDATION_ERROR',
        },
      }
    }
  }
  const server = new ChiPlotServer(
    { name: 'chiplot', version: pkg.version },
    {
      instructions: globalInstructions,
    },
  )
  const ui = dialogs(server.server)
  let sourcesRegistry = new Sources()
  let refs = new Session()
  canvas.onState(() => refs.sync(canvas.status()))
  let session = new FileSession(ui)
  canvas.onConnectionChange(() => {
    refs = new Session()
    session.close()
    sourcesRegistry = new Sources()
    session = new FileSession(ui)
  })
  function fileAccess() {
    let defaultOutput
    try {
      locations.downloads()
      defaultOutput = 'downloads/ChiPlot'
    } catch {
      defaultOutput = null
    }
    return {
      localPaths: true,
      fileUri: true,
      filePicker: hasPicker,
      fileReferences: true,
      defaultOutput,
      customOutput: ui.interactive,
    }
  }
  const text = (value) => ({ type: 'text', text: value })
  const info = (message) => ({ content: [text(message)] })
  const state = () => ({
    ...canvas.status(),
    ...discovery.status(),
    protocol: 3,
    multiTable: true,
    fileAccess: fileAccess(),
  })
  const versionInput = {
    connectionId: handle,
    baseRevision: z.number().int().nonnegative(),
  }
  function metadata({ connectionId, chartType, revision, versions }) {
    return { connectionId, chartType, revision, versions }
  }
  function currentState(includeGuide = false) {
    const status = state()
    if (status.connected && !management(status, chartSpec(defaultChart()))) delete status.dataManagement
    if (status.figureExport)
      status.figureExport = {
        version: 1,
        formats: availableFormats(status),
        canSave: !!status.fileAccess.defaultOutput || status.fileAccess.customOutput,
      }
    const guide =
      includeGuide && status.connected
        ? quickGuide(chartSpec(defaultChart()), !!status.layerManagement)
        : undefined
    return { ...info(JSON.stringify({ ...status, guide })), structuredContent: status }
  }

  const tools = []
  function register(name, inputSchema, run) {
    const description = toolPrompts[name]
    if (!description) throw new Error(`Missing tool prompt for ${name}.`)
    const validator = z.strictObject(inputSchema)
    tools.push({ name, description, inputSchema: schemas[name] })
    server.registerTool(name, { description, inputSchema: z.looseObject({}) }, async (input, extra) => {
      let args = {}
      try {
        const sessionRefs = refs
        const ctx = adapter.prepare(name, input, sessionRefs, canvas.status())
        if(ctx.local){
          if(values['text-results'])ctx.local.content.push(text(JSON.stringify(ctx.local.structuredContent)))
          return ctx.local
        }
        args = validator.parse(ctx.args)
        if (args.chartType) args.chartType = directoryIndex.resolve(args.chartType)
        const raw = await run(args, extra.signal)
        if (sessionRefs !== refs && !['get_canvas', 'open_canvas'].includes(name))
          throw new CanvasError('CONNECTION_CHANGED', 'Connection changed.')
        if (
          adapter.prepare === prepare &&
          raw.structuredContent?.revision !== undefined &&
          raw.structuredContent.revision !== canvas.status().revision &&
          name !== 'get_canvas' &&
          name !== 'open_canvas'
        )
          throw new CanvasError(
            'REVISION_CONFLICT',
            'Canvas changed before delivery. Recheck the canvas, do not replay.',
          )
        const reply = adapter.respond(name, input, ctx, raw, refs, canvas.status())
        if (values['text-results'] && reply.structuredContent)
          reply.content.push(text(JSON.stringify(reply.structuredContent)))
        return reply
      } catch (error) {
        if (error instanceof z.ZodError) {
          const fields = error.issues.map((issue) => issue.path.join('.')).slice(0, 8)
          error = new Error(name + ' invalid arguments ' + JSON.stringify(fields.map((f) => f.split('.').at(-1))))
        }
        const code =
          error instanceof FileError ||
          error instanceof CanvasError ||
          error instanceof ExportError ||
          error instanceof ChartError
            ? error.code
            : 'VALIDATION_ERROR'
        const current = canvas.status()
        const same = current.connected && current.connectionId === args.connectionId
        refs.sync(current)
        const failure = {
          isError: true,
          content: [text(error.message)],
          structuredContent:
            adapter.error?.(error, args, current) ??
            refs.output({
              code,
              ...(same && current.sharePreview && error.dataInfo),
              ...(current.sharePreview && error.scopeInfo?.base === refs.base && error.scopeInfo),
              ...(error.candidates && { candidates: error.candidates }),
              ...(error.issues && current.sharePreview ? { issues: error.issues } : {}),
              ...(same
                ? adapter.prepare === prepare
                  ? { base: refs.base, revision: current.revision }
                  : { ...metadata(current), baseRevision: args.baseRevision }
                : {}),
            }),
        }
        if (values['text-results']) failure.content.push(text(JSON.stringify(failure.structuredContent)))
        return failure
      }
    })
  }

  async function render(command, file, remember) {
    if (refs.preview?.path && !existsSync(refs.preview.path)) refs.preview = undefined
    if (
      refs.preview?.revision === command.baseRevision &&
      canvas.status().sharePreview &&
      ['update', 'draw', 'layers', 'restore'].includes(command.op)
    )
      command.delivered = command.baseRevision
    const result = await canvas.run(command, file)
    const { png, sharePreview, summary } = result
    const sources = remember?.()
    const data = {
      ...metadata(result),
      ...(sharePreview && result.applied?.length ? { applied: result.applied } : {}),
      ...(sharePreview ? result.dataInfo : result.dataInfo && { changed: result.dataInfo.changed }),
      ...(sharePreview && sources?.length && !command.drawingFile ? { sources } : {}),
    }
    if (command.op === 'data' && result.dataInfo?.changed === false)
      return { ...info('Unchanged.'), structuredContent: { ...data, ...layerSummary(result) } }
    if (sharePreview && result.reused && refs.preview) {
      return {
        content: [],
        structuredContent: { ...data, ...layerSummary(result), reused: true, previewPath: refs.preview.path },
      }
    }
    if (sharePreview && !png) throw new Error('No preview returned. Check the canvas before retrying.')
    // The chart is already committed. A temp-file failure must not trigger a second edit.
    const previewPath =
      sharePreview && discovery.status().instance.client === 'Codex'
        ? await previewAttachment(png).catch(() => undefined)
        : undefined
    return {
      content: sharePreview
        ? [{ type: 'image', mimeType: 'image/png', data: png }]
        : [text('Preview sharing is off. View the chart in ChiPlot.')],
      structuredContent: {
        ...data,
        preview: sharePreview ? 'attached' : 'canvas only',
        ...(previewPath ? { previewPath } : {}),
        ...layerSummary(result),
        ...(sharePreview && summary ? { summary } : {}),
      },
    }
  }

  register(
    'open_canvas',
    {
      chartType: chartType.optional(),
      target: z.enum(['embedded', 'system']).optional().describe(parameterPrompts.target),
    },
    async ({ target, chartType = defaultChart() }) => {
      if (canvas.status().connected) {
        if (defaultChart() !== chartType)
          throw new ChartError(
            'CHART_CONNECTION_CONFLICT',
            'Disconnect the current chart before switching chart type.',
          )
        return currentState(true)
      }
      const { instance } = discovery.status()
      const url = chartUrl(origin, chartType)
      const launch = url + '#chiplot=' + instance.id + '.' + canvas.issueLaunch(chartType)
      if (values.manual || target === 'embedded' || (!target && instance.client === 'Codex'))
        return info(launch)
      const [program, ...args] =
        process.platform === 'darwin'
          ? ['open', launch]
          : process.platform === 'win32'
            ? ['rundll32.exe', 'url.dll,FileProtocolHandler', launch]
            : ['xdg-open', launch]
      try {
        await promisify(execFile)(program, args, { timeout: 10000 })
      } catch {
        throw new Error(
          'Could not open a browser. Open ' + url + ' and select ' + instance.name + ' in the Agent drawer.',
        )
      }
      return info('Chart opened for ' + instance.name + '. Check get_canvas before drawing.')
    },
  )

  register(
    'get_canvas',
    {
      waitMs: z.int().min(0).max(10000).optional(),
      includeGuide: z.boolean().optional(),
    },
    async ({ waitMs, includeGuide }) => {
      await canvas.wait(waitMs)
      const current=canvas.status()
      if(current.operationStatus===1&&!current.busy) await canvas.run({op:'sync'})
      return currentState(includeGuide)
    },
  )

  function defaultChart() {
    return chartType.parse(canvas.status().chartType ?? charts[0].chartType)
  }

  async function catalog(op, chartType, query) {
    if (query && canvas.status().compactControls) query.detail ??= 'compact'
    const result = await canvas.run({ op, chartType, query })
    const page = compactPage(result.catalog, query)
    if (
      !page ||
      !(op === 'describe' ? page.groups : page.controls) ||
      (page.source === 'current' && !result.sharePreview)
    ) {
      throw new Error('Control metadata unavailable. Check the canvas and sharing settings.')
    }
    return { ...metadata(result), ...page }
  }

  register(
    'list_chart_types',
    {
      search: z.string().trim().max(100).optional(),
      category: z.string().trim().max(100).optional(),
      offset: z.int().nonnegative().optional(),
      limit: z.int().min(1).max(50).optional(),
    },
    (args) => info(JSON.stringify(directoryIndex.list(args))),
  )

  register(
    'describe_chart',
    {
      chartType: chartType.optional(),
      detail: controlQuery.detail,
    },
    async ({ chartType = defaultChart(), detail }) => {
      const status = canvas.status()
      const same = status.connected && defaultChart() === chartType
      if (detail !== 'full' || (status.connected && !same)) {
        const guide =
          detail === 'full'
            ? chartDescription(chartType)
            : quickGuide(chartSpec(chartType), !same || !!status.layerManagement)
        return {
          ...info(JSON.stringify(guide)),
          structuredContent: same ? metadata(status) : { connected: false },
        }
      }
      const page = canvas.status().connected ? await catalog('describe', chartType) : { connected: false }
      const current = canvas.status()
      const result = {
        ...chartDescription(chartType, !current.connected || !!current.layerManagement),
        ...page,
      }
      if (same && !management(current, chartSpec(chartType))) delete result.dataManagement
      return {
        ...info(JSON.stringify(result)),
        structuredContent: page.connected === false ? page : metadata(result),
      }
    },
  )

  register(
    'get_controls',
    {
      chartType: chartType.optional(),
      ...controlQuery,
    },
    async ({ chartType = defaultChart(), ...query }) => {
      const page = controlPage(await catalog('controls', chartType, query), query)
      return { ...info(JSON.stringify(page)), structuredContent: metadata(page) }
    },
  )

  register(
    'update_controls',
    {
      ...versionInput,
      changes:changes.optional().default([]),
      placements:z.array(z.strictObject({layerId:z.uuid(),part:z.literal('legend'),anchor:z.enum(['topLeft','center','bottomRight']),x:z.number().optional(),y:z.number().optional(),unit:z.enum(['px','mm']).default('mm')}).refine(p=>p.x!==undefined||p.y!==undefined)).min(1).max(128).optional(),
      onConflict: z.enum(['reject', 'retry_latest']).optional().describe(parameterPrompts.onConflict),
    },
    (args) => render({ op: 'update', ...args }),
  )

  register(
    'inspect_table',
    {
      file: fileSource.optional().describe(parameterPrompts.file),
      sheet,
      offset: z.int().min(0).max(99).optional(),
      limit: z.int().min(1).max(20).optional(),
      columnOffset: z.int().min(0).max(511).optional(),
      columnLimit: z.int().min(1).max(50).optional(),
      chartType: chartType.optional(),
      ...tableInputs,
    },
    async (args, signal) => {
      const { connectionId, sharePreview, revision } = canvas.status()
      if (!sharePreview) throw new Error('Connect a canvas and allow sharing first.')
      if (!!args.tables !== !!args.chartType) throw new Error('Use file/sheet or chartType + tables.')
      const { offset, limit, columnOffset, columnLimit } = args
      const request = { op: 'inspect', connectionId, chartType: args.chartType }
      const check = () => {
        canvas.check({ ...request, baseRevision: revision })
        if (!canvas.status().sharePreview) throw new Error('Sharing is off.')
      }
      const access = session.request(signal, check)
      const { manifest, bytes, remember } = await packInput(
        access,
        chartSpec(args.chartType ?? defaultChart()),
        args,
      )
      const excel = args.file && manifest.sources[0].format === 'xlsx'
      const paged = [offset, limit, columnOffset, columnLimit].some((v) => v !== undefined)
      if ((paged && !excel) || (args.sheet && offset > 0) || (columnOffset !== undefined && !args.sheet))
        throw new Error('Page Excel sheets by offset/limit, specify sheet for columnOffset.')
      const summary = excel && canvas.status().workbookSummary
      if (paged && !summary)
        throw new CanvasError('UNSUPPORTED_CAPABILITY', 'Refresh editor or inspect by sheet.')
      if (summary) request.workbook = { offset, limit, columnOffset, columnLimit }
      access.check()
      const result = await canvas.run({ ...request, ...manifest }, bytes)
      const metadata = args.tables ? result.report : result.table
      if (!result.sharePreview || !metadata) throw new Error('Table metadata unavailable.')
      if (
        summary &&
        (Buffer.byteLength(JSON.stringify(metadata)) > 4096 ||
          (args.sheet && (metadata.sheets.length !== 1 || metadata.sheets[0].name !== args.sheet)))
      )
        throw new Error('Invalid workbook page.')
      if (!summary && args.sheet) metadata.sheets = [args.sheet]
      access.check()
      const sources = remember()
      return {
        ...info(JSON.stringify(metadata)),
        structuredContent: args.file ? { fileRef: sources[0].fileRef } : { sources },
      }
    },
  )

  register(
    'draw_chart',
    {
      chartType: chartType,
      ...versionInput,
      ...tableInputs,
      ...updateFields,
      layers: drawLayers,
      drawingFile: fileSource.optional().describe(parameterPrompts.drawingFile),
      changes: drawChanges.optional(),
    },
    async (args, signal) => {
      const { mode = 'draw', tables, relations, drawingFile, changes, ...rest } = args
      if (mode !== 'draw')
        return updateData(
          {
            canvas,
            session,
            sources: sourcesRegistry,
            signal,
            spec: chartSpec(args.chartType),
            render,
            metadata,
          },
          args,
        )
      if (Object.keys(updateFields).some((k) => k !== 'mode' && k in rest))
        throw new Error('Data options require refresh or replace.')
      const command = { op: 'draw', ...rest }
      const spec = chartSpec(rest.chartType)
      const check = () => {
        canvas.check(command)
        if (rest.layers) requireLayers(canvas.status(), spec)
      }
      check()
      if (rest.chartType !== defaultChart())
        throw new Error('This chart type does not match the connected editor.')
      if (rest.layers && (!tables || drawingFile))
        throw new Error('Initial layers require tables and exclude drawingFile.')
      const inputSpec = rest.layers ? checkLayerSources(spec, rest.layers, tables, true) : spec
      const access = session.request(signal, check)
      if (tables && management(canvas.status(), spec)) access.stage = sourcesRegistry.stage()
      const { manifest, bytes, remember } = await packInput(access, inputSpec, {
        tables,
        relations,
        drawingFile,
      })
      access.check()
      return render(
        { ...command, ...manifest, changes: changes?.length ? changes : undefined },
        bytes,
        remember,
      )
    },
  )

  register('manage_layers', layerInputs(versionInput), async (args, signal) => {
    checkAction(args)
    const { action, tables, operations, layerId, layerType, target, baseRevision, connectionId, ...query } =
      args
    const spec = chartSpec(defaultChart())
    const command = {
      op: 'layers',
      action,
      operations,
      layerId,
      layerType,
      target,
      query,
      chartType: spec.chartType,
      connectionId: connectionId ?? canvas.status().connectionId,
      baseRevision,
    }
    const check = () => {
      canvas.check(command)
      requireLayers(canvas.status(), spec)
    }
    check()
    if (action === 'describe' && canvas.status().compactControls) query.detail ??= 'compact'
    const input = operations && checkLayerSources(spec, operations, tables)
    if (
      action.endsWith('_table') ||
      action === 'list_tables' ||
      operations?.some((op) => dataOps.includes(op.op))
    )
      return updateData({ canvas, session, sources: sourcesRegistry, signal, spec, render, metadata }, args)
    const access = session.request(signal, check)
    if (tables && action === 'apply' && management(canvas.status(), spec))
      access.stage = sourcesRegistry.stage()
    const { manifest, bytes, remember } = tables ? await packInput(access, input, { tables }) : {}
    access.check()
    const request = { ...command, ...manifest }
    if (action === 'apply') return render(request, bytes, remember)
    const result = await canvas.run(request, bytes)
    const { layerInfo, catalog, layers, sharePreview } = result
    if (
      !layerInfo ||
      (action === 'describe' && (!catalog || (!sharePreview && (layerId || catalog.source === 'current'))))
    )
      throw new CanvasError(
        'LAYER_CONTROL_ERROR',
        'Layer information unavailable. Check the sharing setting.',
      )
    const meta = metadata(result)
    const page = sharePreview
      ? action === 'list'
        ? layerPage(layerInfo, layers, query)
        : { ...layerInfo, layers }
      : { supported: layerInfo.supported, valid: layerInfo.valid }
    if (action === 'describe') {
      const contract = layerSpecs.find((s) => s.type === (layerType ?? layerInfo.type))
      Object.assign(page, {
        type: contract?.type,
        input: contract?.input,
        relation: contract?.relation,
        target: layerInfo.target,
        ...compactPage(catalog, query),
      })
    }
    return {
      ...info(JSON.stringify(controlPage({ ...meta, ...page }, query))),
      structuredContent: { ...meta, ...(sharePreview && remember ? { sources: remember() } : {}) },
    }
  })

  register('get_preview', {}, () => render({ op: 'preview' }))

  register(
    'restore_revision',
    {
      ...versionInput,
      revision: z.number().int().positive(),
    },
    (args) => render({ op: 'restore', ...args }),
  )

  register(
    'create_layout',
    {
      ...versionInput,
    },
    async (args) => {
      const result = await canvas.run({ op: 'layout', ...args })
      if (result.revision !== args.baseRevision)
        throw new CanvasError('REVISION_CONFLICT', 'The canvas changed before layout.')
      if (!result.layoutId) throw new Error('Could not prepare the layout.')
      return {
        ...info(origin + '/figure_layout.html?figureProject=' + result.layoutId),
        structuredContent: { ...metadata(result), sharePreview: result.sharePreview },
      }
    },
  )

  register('export_figure', { ...versionInput, ...exportInput }, async (args, signal) => {
    const { connectionId, baseRevision, outputs: requested } = args
    const command = { op: 'exportFigure', connectionId, baseRevision, outputs: requested }
    canvas.check(command)
    validateExport(args, canvas.status())
    const access = session.request(signal, () => canvas.check(command))
    const target = await destination(access, args)
    const batch = createBatch(target, args, canvas.status())
    try {
      const result = await canvas.run(command, undefined, batch)
      canvas.check(command)
      const files = batch.commit()
      const sharePreview = result.sharePreview && canvas.status().sharePreview
      return {
        content: files.map((f) => text(f.path)),
        structuredContent: {
          ...metadata(result),
          sharePreview,
          files: sharePreview ? files : files.map(({ path }) => ({ path })),
        },
      }
    } finally {
      batch.dispose()
    }
  })

  register('save_json', { ...versionInput, ...destinationInput }, async (args, signal) => {
    const { connectionId, baseRevision } = args
    const command = { op: 'export', connectionId, baseRevision }
    const access = session.request(signal, () => canvas.check(command))
    const target = await destination(access, args)
    access.check()
    const result = await canvas.run(command)
    access.check()
    const { file, fileRef } = saveDrawing(target, result, args.fileName, access.refs)
    return {
      ...info(file),
      structuredContent: { ...metadata(result), sharePreview: result.sharePreview, fileRef },
    }
  })

  server.server.oninitialized = () => discovery.identify(server.server.getClientVersion()?.name)
  server.server.onclose = () => {
    refs = new Session()
    session.close()
    sourcesRegistry = new Sources()
    discovery.close()
    canvas.close()
  }
  process.stdin.once('end', () => server.close())
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }))
  await server.connect(new StdioServerTransport())
}
