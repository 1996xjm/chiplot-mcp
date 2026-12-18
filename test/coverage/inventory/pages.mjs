import { webProject, webRoot } from '../../web-project.mjs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { existsSync, readFileSync, readdirSync } from 'node:fs'

export const mcp = fileURLToPath(new URL('../../../', import.meta.url))
export const vue = webRoot && webProject().vue
export const requireVue = (name) => webProject().requireVue(name)
const vite = async () => webProject().importVue('node_modules/vite/dist/node/index.js')
export const build = async (...args) => (await vite()).build(...args)
export const preview = async (...args) => (await vite()).preview(...args)
const loadConfigFromFile = async (...args) => (await vite()).loadConfigFromFile(...args)
const other = {
  figure_layout: '排版',
  index: '首页',
  'legacy-index': '旧首页',
  myTrees: '树管理',
  treeVersionHistory: '历史',
  treeGallery: '图库',
  tvbot: 'TVBOT',
}
export const config = async (renderer) =>
  (
    await loadConfigFromFile(
      { command: 'build', mode: 'production' },
      path.join(vue, renderer === 'svg' ? 'vite.config.ts' : 'vite.canvas.config.ts'),
      vue,
      'silent',
    )
  ).config

export async function inventory(profiles, contracts) {
  const chartSpecs = contracts ?? (await import('../../../charts.mjs')).chartSpecs
  const ts = requireVue('typescript')
  const registry = readFileSync(path.join(vue, 'src/figureLayout/chartRegistry.ts'), 'utf8')
  const js = ts.transpile(registry, { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 })
  const { charts } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  const pages = [],
    excluded = [],
    errors = []
  if (new Set(charts.map((c) => c.drawingType)).size !== charts.length) errors.push('图表标识重复')
  for (const renderer of ['svg', 'canvas']) {
    const settings = await config(renderer)
    const root = settings.root || vue
    const inputs = Object.values(settings.build.rollupOptions.input).map((p) =>
      path.relative(root, path.resolve(root, p)),
    )
    const onDisk = readdirSync(root).filter((f) => f.endsWith('.html'))
    const expected = charts.filter((c) => renderer === 'svg' || c.canvas)
    for (const file of new Set([...inputs, ...onDisk, ...expected.map((c) => c.plotType + '.html')])) {
      const stem = path.basename(file, '.html')
      const page = (renderer === 'svg' ? '/' : '/canvas/') + file
      const match = expected.filter((c) => c.plotType === stem)
      if (!match.length && renderer === 'svg' && Object.hasOwn(other, stem)) {
        excluded.push({ page, reason: other[stem] })
        continue
      }
      if (
        match.length !== 1 ||
        inputs.filter((f) => f === file).length !== 1 ||
        !existsSync(path.resolve(root, file))
      )
        errors.push('入口或注册不一致 ' + page)
      const { drawingType: chartType, displayName: name } = match[0] || {}
      const key = chartType + '.' + renderer
      pages.push({
        key,
        chartType,
        plotType: stem,
        name,
        renderer,
        page,
        agentRegistered: chartSpecs.some((c) => c.page === page && c.chartType === chartType),
        coverageLevel: profiles[key]?.level || 'inventory',
      })
    }
  }
  for (const c of chartSpecs)
    if (!pages.some((p) => p.page === c.page && p.agentRegistered)) errors.push('MCP 入口不存在 ' + c.chartType)
  for (const key of Object.keys(profiles))
    if (!pages.some((p) => p.key === key)) errors.push('无对应入口 ' + key)
  return { charts: charts.length, pages, excluded, errors }
}
