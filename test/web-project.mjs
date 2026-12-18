import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const checkout = fileURLToPath(new URL('../', import.meta.url))
const possibleRoots = process.env.CHIPLOT_WEB_ROOT
  ? [path.resolve(process.env.CHIPLOT_WEB_ROOT)]
  : ['../ChiPlot', '../xiaochi_coding', '../..'].map((root) => path.resolve(checkout, root))

export const webRoot = possibleRoots.find((root) =>
  existsSync(path.join(root, 'static/xiaochiPlot/vue3/package.json')),
)

export function webProject() {
  if (!webRoot) throw new Error('Set CHIPLOT_WEB_ROOT to the ChiPlot website checkout for browser tests.')
  const plotRoot = path.join(webRoot, 'static/xiaochiPlot')
  const vue = path.join(plotRoot, 'vue3')
  return {
    plotRoot,
    vue,
    requireVue: createRequire(path.join(vue, 'package.json')),
    importVue: (file) => import(pathToFileURL(path.join(vue, file)).href),
  }
}
