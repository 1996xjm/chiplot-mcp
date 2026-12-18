import path from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import { vue } from './pages.mjs'
import { record, resolved } from '../mapping/features.mjs'

// Aliases are business outcomes, not button counts. Unrecognised handlers remain visible.
const policies = [
  ['data.import.excel', 'equivalent', 'draw_chart', 'select-file addFile'],
  ['data.import.csv', 'equivalent', 'draw_chart', 'select-file'],
  ['data.replace', 'equivalent', 'draw_chart', 'select-file'],
  ['data.view', 'partial', 'inspect_table', 'viewMainData viewMetaData'],
  ['data.examples', 'missing', null, 'viewEexampleData'],
  ['data.restore', 'direct', 'draw_chart', 'importOriginalJsonData'],
  ['export.json', 'direct', 'save_json', 'exportOriginalJsonData'],
  ['export.resolution', 'missing', null, 'setRasterResolution'],
  ['layout.create', 'direct', 'create_layout', 'figure-layout-export-button'],
  ['layout.append', 'missing', null, 'figure-layout-add-trigger'],
  ['layout.open', 'manual', null, 'Open Layout'],
  ['canvas.reset', 'missing', null, 'resetZooming'],
  ['canvas.zoom', 'manual', null, 'gene-zoom-level gene-zoom-in gene-zoom-out'],
  ['canvas.wheel', 'manual', null, 'plot-workbench-wheel-mode'],
  ['canvas.fit', 'manual', null, 'gene-zoom-fit'],
  ['canvas.artboard', 'manual', null, 'plot-workbench-artboard-only'],
  ['ui.help', 'manual', null, 'plot-workbench-wheel-help plot-help-link'],
  ['ui.language', 'manual', null, 'changeLanguage'],
  ['ui.controls', 'manual', null, 'plot-workbench-control-toggle hideControlContainer tabSelect hTabSelect'],
  [
    'ui.layers',
    'manual',
    null,
    'plot-workbench-layer-toggle hideLayerContainer hideLayerDataChooseBox selectLayer',
  ],
  [
    'ui.hover',
    'manual',
    null,
    'showLayerInformationHoverBox hideLayerInformationHoverBox hideScaleBox showScaleBox',
  ],
  ['ui.confirm', 'manual', null, 'YesOrNoMessageObj hideYesOrNoMessageBox'],
  ['canvas.resize', 'equivalent', 'update_controls', 'resize dragEagle'],
  ['canvas.margin', 'equivalent', 'update_controls', 'marginEagle'],
  ['axis.break', 'equivalent', 'update_controls', 'commit modeChanged toggle applyAxisBreak axis-break-add'],
  ['palette.choose', 'equivalent', 'update_controls', 'chooseColor changeColorSet hideColorSelecter'],
  ['palette.gradient', 'missing', null, 'chooseColorBar changeColorBar hideColorBarSelecter'],
  ['palette.smart', 'partial', 'update_controls', 'smart-palette-button openSmartPalette'],
  ['layers.source.load', 'partial', 'manage_layers', 'addLayerDataFile'],
  ['layers.source.delete', 'missing', null, 'deleteLayerDataFile'],
  ['layers.columns', 'equivalent', 'manage_layers', 'selectAllColumns deselectAllColumns selectLayerFile'],
  ['layers.add', 'direct', 'manage_layers', 'selectLayerType addDataLyer addDataLyerSubmit'],
  ['layers.rename', 'direct', 'manage_layers', 'layerNameInputBlur changeLayerName'],
  ['layers.hide', 'direct', 'manage_layers', 'hideLayer'],
  ['layers.show', 'direct', 'manage_layers', 'hideLayer'],
  ['layers.delete', 'direct', 'manage_layers', 'deleteLayer'],
  ['layers.update', 'direct', 'manage_layers', 'layer-style'],
  ['layers.legend.drag', 'equivalent', 'manage_layers', 'legend-position'],
  ['history.restore', 'direct', 'restore_revision', 'agent-history'],
  ['connection.approval', 'manual', null, 'agent-connection'],
]
const handlers = new Set(['setAxisTextAnchor', 'set', 'handleClick', 'editControlLength', 'editLiteralUnit', 'dragScaleValue'])
export function templateEvents(source) {
  return [...source.matchAll(/(?:@|v-on:)([\w.:-]+)\s*=\s*("[^"]+"|'[^']+')/g)].map((m) => ({
    event: m[1],
    handler:
      m[2]
        .slice(1, -1)
        .replace(/^!a.value.literalUnit && /, '')
        .match(/^[\w$]+/)?.[0] || m[2].slice(1, -1),
    expression: m[2].slice(1, -1),
    line: source.slice(0, m.index).split('\n').length,
  }))
}
function action(r, id, support, tool, evidence) {
  const f = record(r, {
    id,
    scope: id.startsWith('data.') ? 'data' : 'action',
    category: id.split('.')[0],
    support: resolved(r, tool, support),
    agentTool: tool,
    source: 'native workbench',
    origins: [],
  })
  if (!f.origins.includes(evidence)) f.origins.push(evidence)
  return f
}
function map(r, key, evidence) {
  if (handlers.has(key)) return
  const rules = policies.filter(([, , , keys]) => keys === key || keys.split(' ').includes(key))
  if (!rules.length) action(r, 'unknown.' + key, 'unclassified', null, evidence)
  for (const [id, status, tool] of rules) {
    if(id==='export.resolution' && r.features.some(f=>f.id==='export.png' && f.support==='direct'))
      action(r,id,'equivalent','export_figure',evidence)
    else action(r,id,status,tool,evidence)
  }
}
export async function scanActions(s, r, state, leaves, variant) {
  for (const f of leaves.filter((f) => ['file', 'button'].includes(f.type) || f.event)) {
    if (f.event === 'export') {
      for (const fmt of state.figure.export['Save figure'].format.optionList) {
        const supported=s.figureExport?.canSave && s.figureExport.formats.includes(fmt.replaceAll(' ','_'))
        const f=action(r, 'export.' + fmt.replaceAll(' ', '-'), supported?'direct':'missing',
          supported?'export_figure':null, 'Save figure / ' + fmt)
        if (!supported) f.reason='原生下载选项存在，当前 MCP 无对应的本地文件生成能力'
      }
    } else map(r, f.event || f.path.at(-1), variant + ' / ' + f.path.join(' / '))
  }
  if (variant !== 'base') {
    if (leaves.some((f) => f.path[1] === 'Position')) map(r, 'legend-position', 'legendDragData')
    return
  }
  for (const file of [
    s.entry.plotType + '.html',
    'vite-plugins/plotWorkbenchHeader.html',
    'src/components/PlotRuntimeComponents.ts',
    'src/components/AxisBreakEditor.ts',
  ]) {
    const source = readFileSync(path.join(vue, file), 'utf8')
    for (const e of templateEvents(source))
      map(r, e.handler, file + '#' + e.line + ' ' + e.event + ' ' + e.handler)
  }
  // The smart palette is a native dialog with several independent operations.
  const palette = 'src/components/palette'
  const features = {
    PaletteImage: 'image',
    PaletteGenerator: 'generate',
    PaletteAssignments: 'assign',
    PaletteCollection: 'collection',
    PalettePreview: 'preview',
    SmartPaletteDialog: 'dialog',
  }
  for (const file of readdirSync(path.join(vue, palette)).filter((f) => f.endsWith('.vue'))) {
    const key = features[path.basename(file, '.vue')]
    for (const e of templateEvents(readFileSync(path.join(vue, palette, file), 'utf8'))) {
      const f = action(
        r,
        'palette.' + (key || file),
        key ? (key === 'assign' ? 'partial' : 'missing') : 'unclassified',
        key === 'assign' ? 'update_controls' : null,
        file + ' ' + e.event + ' ' + e.expression,
      )
      f.module = 'smartPalette'
    }
  }
  const ui = await s.page.evaluate(() => {
    const out = []
    for (const el of document.querySelectorAll(
      'button,select,input,textarea,a,[role="button"],[role="menuitem"],dialog',
    )) {
      if (el.closest('.agent-dock,#agent-panel') || el.classList.contains('agent-handle')) continue
      const key =
        el.id ||
        el.classList[0] ||
        el.getAttribute('aria-label') ||
        el.title ||
        el.placeholder ||
        el.textContent.trim().slice(0, 40)
      const shown = el.getClientRects().length > 0
      out.push({
        tag: el.tagName,
        type: el.type,
        key,
        visible: shown,
        disabled: el.disabled,
        classes: [...el.classList],
      })
    }
    return out
  })
  r.ui = ui
  const bound = new Set(leaves.map((l) => l.path.join('')))
  for (const { key, classes, tag, type } of ui) {
    if (!key && ['checkbox', 'color'].includes(type)) continue
    if (!key && tag === 'A') continue // Empty anchor placeholders lack an actionable label.
    if (!key) {
      map(r, 'anonymous-' + tag + '-' + type, 'DOM ' + tag)
      continue
    }
    if (bound.has(key) || ['mybutton', 'version'].includes(key) || key === 'a-switch') continue

    if (tag === 'SELECT' && key === state.types.join('')) continue
    if (tag === 'SELECT' && key === 'AutoManual') continue
    map(
      r,
      classes.includes('figure-layout-add-trigger') ? 'figure-layout-add-trigger' : key,
      'DOM ' + tag + ' ' + key,
    )
  }
  if (s.dataManagement?.version===1) {
    for (const id of ['layers.source.load','layers.source.delete','layers.source.refresh','layers.source.replace','layers.source.dependencies','layers.source.rebind',
      'data.refresh','data.replace.preserveStyles','data.refresh.workbook','data.validate.relations','data.validate.styleCompatibility','data.rollback']) {
      const layer=id.startsWith('layers.')
      const field=layer?(id.endsWith('.rebind')?'rebind':'layerTables'):id.includes('replace')?'replace':'refresh'
      const tool=layer?'manage_layers':'draw_chart'
      const support=resolved(r,tool,s.dataManagement[field]?'direct':'missing')
      const f=action(r,id,support,tool,layer?'layerDataFlieList / layerList':'originalData / figureData')
      f.support=support
      f.agentTool=tool
    }
  }
  if (state.types?.length) map(r, 'layer-style', '原生图层属性编辑')
  map(r, 'agent-history', '版本抽屉')
  map(r, 'agent-connection', '浏览器本机访问确认')
}
export function scanTypes(r, native, declared) {
  r.layerTypes = native
  for (const name of native) {
    const mapping = declared?.find((item) => Object.values(item.nativeTypes).includes(name))
    if (!mapping) action(r, 'layer.type.' + name, 'unclassified', null, 'layerTypeList / ' + name)
    else action(r, 'layers.add', 'direct', 'manage_layers', 'layerTypeList / ' + name)
  }
}
