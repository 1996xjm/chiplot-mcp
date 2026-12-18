import manifest from './manifest.json' with { type: 'json' }
import names from './names.json' with { type: 'json' }
const key = (s) => s.toLowerCase().trim().replace(/\s+/g, ' ')
export function preset(s) {
  if (['横向柱状图', 'horizontal bar chart', '横向的柱形图', '横着显示的柱状图'].includes(key(s)))
    return 'horizontal'
  if (['竖向柱状图', '纵向柱状图', '垂直柱形图', 'vertical bar chart'].includes(key(s))) return 'vertical'
}
// Read-only suggestions. Preserve chart qualifiers and never feed these
// guesses into directoryIndex.resolve or the launch URL.
function chartHints(query) {
  const bar = /柱|条形|bars?|并排.*误差/.test(query)
  if (bar) {
    const group = /分组|组间|并排|并列|簇|group|cluster/.test(query)
    const error = /误差|置信区间|error/.test(query)
    if (/堆|叠|积|stack/.test(query)) return group ? 'groupStackedbarPlot' : 'stackedBarPlot'
    if (error) return group ? 'groupErrorBarPlot' : 'errorBarPlot'
    if (group) return 'groupBarPlot'
    if (!/条形/.test(query)) return 'barPlot'
  }
  if (/网络|节点|连边|network|node/.test(query)) return 'networkPlot'
  if (/热[力图]|矩阵|heatmap/.test(query)) return 'heatmap'
  if (/饼|扇形|扇区|pie/.test(query)) return 'piePlot'
}
export function nativeDirectory({ search = '', category, offset = 0, limit = 20 }) {
  const q = key(search),
    ranked = []
  for (const p of manifest.pages) {
    if (category && ![p.renderer, p.profile, p.status].includes(category)) continue
    const terms = [p.chartType, p.key, p.plotType, p.name, ...(names[p.chartType] ?? [])].map(key)
    const broad = chartHints(q)
    const score =
      !q || terms.includes(q)
        ? 0
        : broad === p.chartType
          ? 1
          : terms.some((s) => s.includes(q))
            ? 2
            : q === '条形图' && /barplot$/i.test(p.chartType)
              ? 2
              : -1
    if (score < 0) continue
    const { chartType, name, renderer, status } = p
    ranked.push({
      score,
      item: {
        chartType,
        name,
        renderer,
        status,
        ...(chartType === 'barPlot' && preset(q) && { orientation: preset(q) }),
      },
    })
  }
  ranked.sort((a, b) => a.score - b.score)
  const charts = ranked.slice(offset, offset + limit).map((r) => r.item)
  while (Buffer.byteLength(JSON.stringify(charts)) > 4000) charts.pop()
  return {
    charts,
    total: ranked.length,
    ...(charts.length + offset < ranked.length && { nextOffset: charts.length + offset }),
  }
}
export function guide(spec, features) {
  const { chartType, tables, relations } = spec
  const entry = manifest.pages.find((p) => p.agentRegistered && p.chartType === chartType)
  const use = (k) => !features || features.includes(k)
  const ids = entry?.quick?.filter((k) => !k.startsWith('layer.') || use('layerManagement'))
  const info = {
    chartType,
    tables: tables.map((t) => ({
      role: t.role,
      required: t.requiredColumns,
      maxRows: t.maxRows,
      unique: t.unique,
      finite: t.finiteNumber,
      ...(t.minCount !== 1 || t.maxCount !== 1 ? { count: [t.minCount, t.maxCount] } : {}),
    })),
    ...(relations.length && {
      relations: relations.map((r) =>
        r.type === 'foreignKey' ? r.from.join('.') + '->' + r.to.join('.') : r,
      ),
    }),
    ...(use('semanticControls') && { controls: ids }),
    ...(use('layerManagement') &&
      spec.layers?.length &&
      spec.layerTable && {
        layerTable: { role: spec.layerTable.role, maxRows: spec.layerTable.maxRows },
        source: { table: 'alias', key: 'header', columns: ['header'] },
        ...(ids?.includes('bar.orientation') && { orientation: ['horizontal', 'vertical'] }),
      }),
    ...(use('layerManagement') &&
      spec.layers && { layers: spec.layers.map(({ type, target }) => ({ type, target })) }),
  }
  return Buffer.byteLength(JSON.stringify(info)) > 850 ? { chartType, requiresDescription: true } : info
}
