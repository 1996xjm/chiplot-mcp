// Discovery deliberately omits implementation limits. Each operation is
// validated against the strict native request schema after reference expansion.
const s = { type: 'string' },
  i = { type: 'integer' },
  b = { type: 'boolean' },
  n = { type: 'number' }
const list = (items) => ({ type: 'array', items })
const obj = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false })
const choices = (variants) => ({ type: 'string', enum: variants.split(' ') })
const map = { type: 'object', additionalProperties: s }
const file = {
  anyOf: [
    s,
    obj({ pick: { const: true }, format: choices('xlsx csv tsv json'), key: s }, ['pick']),
    obj({ fileRef: s }, ['fileRef']),
  ],
}
const data = { anyOf: [s, list(list({ type: ['string', 'number', 'null'] }))] }
const tables = list(
  obj({ role: s, name: s, targetTableId: s, file, sheet: s, data, columns: map, prepare: map }, ['role']),
)
const basic = {
  id: s,
  path: list(s),
  key: s,
  unit: choices('px pt mm'),
  value: { type: ['number', 'string', 'boolean', 'array'] },
}
const changes = list(
  obj({
    ...basic,
    op: choices('set add multiply step reset copy'),
    target: s,
    targets: list(s),
    from: s,
    select: obj({ all: { const: true }, order: list(i), visible: b, exclude: list(s), count: i }),
  }),
)
const source = obj({ table: s, tableId: s, key: s, columns: list(s) }, ['key', 'columns'])
const layer = { type: s, name: s, target: s, source, colors: map, changes: list(obj(basic, ['value'])) }
const operation = {
  op: choices('add update rename show hide delete add_table refresh_table replace_table delete_table rebind'),
  layerId: s,
  table: s,
  tableId: s,
  key: s,
  columnMap: map,
  onDependents: choices('delete_layers'),
  ...layer,
}
const query = { search: s, offset: i, limit: i }
const detail = choices('compact full')
const controls = { detail, tab: s, group: s, field: s, ...query, limit: { ...i, minimum: 1, maximum: 200 } }
const policies = { validationId: s, onMissingKeys: choices('drop_rows'), onStyleConflict: choices('reset') }
const target = {
  fileName: { ...s, description: 'Base name without path or extension.' },
  outputDir: s,
  outputPath: { ...s, description: 'Single full path with extension, alone.' },
}
const write = (fields = {}, required = []) => obj({ base: s, ...fields }, ['base', ...required])
const chartType = s
export const schemas = {
  list_chart_types: obj({ ...query, category: s, inventory: b }),
  open_canvas: obj({ chartType, target: choices('embedded system') }),
  get_canvas: obj({
    waitMs: i,
    detail: choices('minimal standard full'),
    context: b,
    geometry: choices('summary objects issues'),
    targets: list(s),
    unit: choices('mm px'),
    offset: i,
    limit: i,
  }),
  describe_chart: obj({ chartType, detail }),
  get_controls: obj({ queries: list(s), includeTargets: b, geometry: b, chartType, ...controls }),
  update_controls: write({
    changes,
    placements: list(
      obj(
        {
          target: s,
          part: { const: 'legend' },
          anchor: choices('topLeft center bottomRight'),
          x: n,
          y: n,
          unit: choices('mm px'),
        },
        ['target', 'part', 'anchor'],
      ),
    ),
    onConflict: choices('reject retry_latest'),
  }),
  inspect_table: obj({
    file,
    sheet: s,
    offset: i,
    limit: i,
    columnOffset: i,
    columnLimit: i,
    chartType,
    tables,
    relations: map,
  }),
  draw_chart: write({
    chartType,
    mode: choices('draw refresh replace validate_refresh validate_replace'),
    scope: choices('main source'),
    sourceId: s,
    ...policies,
    tables,
    relations: map,
    drawingFile: file,
    layers: list(obj(layer, ['type', 'target', 'source'])),
    changes,
  }),
  manage_layers: obj(
    {
      action: choices('list describe validate apply list_tables describe_table'),
      base: s,
      layerId: s,
      tableId: s,
      columnOffset: i,
      layerType: s,
      target: s,
      ...controls,
      ...policies,
      tables,
      operations: list(obj(operation, ['op'])),
    },
    ['action'],
  ),
  get_preview: obj({}),
  restore_revision: write({ revision: i }, ['revision']),
  save_json: write(target),
  create_layout: write(),
  export_figure: write(
    {
      ...target,
      outputs: {
        ...list(
          obj(
            {
              format: choices('svg png transparent_png jpg'),
              dpi: { ...i, enum: [96, 150, 300, 600] },
              scale: { ...i, enum: [1, 2, 3, 4] },
            },
            ['format'],
          ),
        ),
        maxItems: 8,
      },
    },
    ['outputs'],
  ),
}
