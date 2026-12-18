import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdtemp, writeFile, realpath, rm, copyFile, readFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { build, config, vue, mcp, requireVue } from '../inventory/pages.mjs'
import { startClient } from '../../client.mjs'

const origin = 'https://chiplot.online'
const { chromium } = requireVue('playwright-core')

// Inject only in a temporary build. Return plain snapshots, never a mutable plot.
function probe(source, id) {
  if (!id.includes('/src/pages/') || !id.endsWith('.ts')) return
  const code = source.replace('void bootMainPlotPage(', 'const ready = bootMainPlotPage(')
  if (!/const ready\s*=\s*boot/.test(code)) return
  return (
    code +
    `
  import {measure} from "../agent/geometry/measurement"
  import {canvasBox,canvasText} from "../agent/geometry/canvas"
  import {buildFigureBlob} from "../core/plot/buildFigureBlob";
  ready.then(p=>{
    if(!p)return
    window.measureFixture=()=>{
      const result=measure(p,({add,root})=>{
        add('labels',root.querySelectorAll('text'))
        add('slices',root.querySelectorAll('.pie-path-style'))
        add('cells',root.querySelectorAll('rect'))
        add('legends',root.querySelectorAll('[class*="legend"]'))
      },(a,b)=>a==='labels'&&b==='labels')
      const c=document.getElementById('heatmap-canvas')
      let bitmap
      if(c){
        const ctx=c.getContext('2d')
        const ratio=c.width/(parseFloat(c.style.width)||c.clientWidth||c.width)
        const bounds=canvasBox({x:0,y:0,width:c.width,height:c.height},new DOMMatrix(),ratio)
        const text=canvasText(ctx,'T1',0,0,ratio)
        bitmap={ratio,bounds,text,precision:'approximate'}
      }
      return {bitmap,canvas:result.canvas,groups:result.objects,issues:result.total}
    }
    window.testHeatmapExport=async()=>{
      const root=p.createExportSvg?.()??p.svg.node()
      const {blob}=await buildFigureBlob({svg:root,unit:"px"},{format:"svg"})
      const svg=new DOMParser().parseFromString(await blob.text(),"image/svg+xml")
      const painted=await buildFigureBlob({svg:p.svg.node(),paint:p.paintRaster?.bind(p)},{format:"png",scale:2})
      const img=await createImageBitmap(painted.blob)
      const c=document.createElement("canvas")
      c.width=img.width;c.height=img.height
      const ctx=c.getContext("2d")
      ctx.drawImage(img,0,0)
      const colors=new Set(new Uint32Array(ctx.getImageData(0,0,c.width,c.height).data.buffer))
      return [svg.querySelectorAll("rect,path").length,colors.size,c.width,Number(p.svg.node().getAttribute("width"))]
    }
    window.nativeSnapshot=()=>{
      const drawing = p.exportOriginalJsonData(true)
      const state=p.layerStateCore?.state
      return JSON.parse(JSON.stringify({
        figure:p.figureData, style:p.styleData, data:drawing.originalData,
        list:p.dictToControlList(p.figureData).map(t=>[t.tabName,t.attrTypeList.map(g=>[g.type,g.attrList.map(a=>a.attrName)])]),
        types:state?.layerTypeList??p.layerTypeList, layer:drawing.layer,
        positions:drawing.layoutNodePositions
      }))
    }
  })`
  )
}
export async function suite(pages, run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'chiplot-coverage-'))
  let browser
  try {
    const builds = {}
    for (const renderer of new Set(pages.map((p) => p.renderer))) {
      const cfg = await config(renderer),
        root = cfg.root || vue,
        outDir = path.join(dir, renderer)
      const input = Object.fromEntries(
        pages
          .filter((p) => p.renderer === renderer)
          .map((p) => [p.plotType, path.join(root, p.plotType + '.html')]),
      )
      await build({
        ...cfg,
        root,
        configFile: false,
        logLevel: 'error',
        publicDir: false,
        plugins: [{ name: 'coverage-readonly', enforce: 'pre', transform: probe }, ...cfg.plugins],
        build: { ...cfg.build, outDir, minify: false, rollupOptions: { input } },
      })
      builds[renderer] = { outDir, base: cfg.base }
    }
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    for (const entry of pages) {
      const folder = path.join(dir, entry.key)
      await mkdir(folder)
      await writeFile(path.join(folder, 'partial.csv'), 'Sample,Treatment\nS1,X\nS4,Y')
      for (const file of ['bar_layers.xlsx', 'network_example.xlsx'])
        await copyFile(path.join(mcp, 'examples', file), path.join(folder, file))
      await run(entry, async (callback) => {
        const context = await browser.newContext({
          viewport: { width: 1350, height: 832 },
          deviceScaleFactor: 1,
          serviceWorkers: 'block',
          locale: 'en-US',
        })
        const errors = []
        const { outDir, base } = builds[entry.renderer]
        let bridge
        try {
          const page = await context.newPage()
          page.setDefaultTimeout(10000)
          const cdp = await context.newCDPSession(page)
          const { targetInfo } = await cdp.send('Target.getTargetInfo')
          await cdp.send('Browser.setPermission', {
            permission: { name: 'loopback-network' },
            setting: 'granted',
            origin,
            browserContextId: targetInfo.browserContextId,
          })
          page.on('pageerror', (e) => errors.push(e.message))
          await context.route('**/*', async (route) => {
            const req = route.request(),
              u = new URL(req.url()),
              f = u.pathname
            if (req.method() === 'GET' && !u.search) {
              if (u.origin === 'https://1996xjm.github.io' && f.endsWith('.css'))
                return route.fulfill({ body: '', contentType: 'text/css' })
              if (u.origin === origin) {
                if (f.endsWith('/heatmap_data.tsv'))
                  return route.fulfill({
                    contentType: 'text/plain',
                    body: 'ID\tC1\tC2\tC3\nR1\t4\t8\t1\nR2\t5\t3\t6',
                  })
                if (f === entry.page)
                  return route.fulfill({ path: path.join(outDir, entry.plotType + '.html') })
                if (f.startsWith(base + 'assets/') && /\.(css|js)$/.test(f))
                  return route.fulfill({ path: path.join(outDir, 'assets', path.basename(f)) })
                if (/^\/static\/xiaochiPlot\/data\/[\w./-]+\.tsv$/.test(f))
                  return route.fulfill({ path: path.join(vue, '..', f.slice('/static/xiaochiPlot/'.length)) })
                if (/\.(ico|png|svg|gif|jpg)$/.test(f)) return route.fulfill({ status: 204 })
              }
            }
            errors.push('blocked ' + req.method() + ' ' + f.slice(0, 80))
            await route.abort()
          })
          const native = () => page.evaluate(() => window.nativeSnapshot())
          let url = origin + entry.page,
            tools = [],
            meta = {}
          const request = async (name, args = {}) => bridge.call(name, args)
          async function invoke(name, args = {}) {
            const r = await request(name, args)
            if (r.isError) throw Error(name + ' ' + r.content[0].text.slice(0, 160))
            if (r.structuredContent?.connectionId) {
              const next = r.structuredContent
              meta =
                next.revision === meta.revision && next.connectionId === meta.connectionId
                  ? { ...meta, ...next }
                  : next
            }
            return r
          }
          const get = async (...args) => JSON.parse((await invoke(...args)).content[0].text)
          if (entry.agentRegistered) {
            bridge = await startClient(folder)
            tools = (await bridge.client.listTools()).tools.map((t) => t.name)
            assert.equal(tools.length, 14)
            const launch = (await invoke('open_canvas', { chartType: entry.chartType, target: 'embedded' }))
              .content[0].text
            assert(launch.startsWith(url + '#chiplot='))
            url = launch
          }
          await page.goto(url)
          await page
            .waitForFunction(() => !!window.nativeSnapshot, null, { timeout: 12000 })
            .catch(() => {
              throw Error('原生探针不可用 ' + errors.join())
            })
          if (bridge) {
            meta = await get('get_canvas', { waitMs: 9000 })
            assert(meta.connected && meta.protocol === 3 && meta.chartType === entry.chartType)
          }
          const edit = async (name, args) => {
            const baseRevision = meta.revision
            const r = await invoke(name, { ...args, baseRevision })
            assert.equal(meta.revision, baseRevision + 1)
            assert.equal(r.content[0].mimeType, 'image/png')
            return r
          }
          const save = async () => {
            const r = await invoke('save_json', { baseRevision: meta.revision })
            assert(!r.content.some((x) => x.type === 'image'))
            assert.equal(r.structuredContent.sharePreview, true)
            const file = r.content[0].text
            assert.equal(path.dirname(file), path.join(await realpath(folder),'ChiPlot'))
            const drawing = JSON.parse(await readFile(file, 'utf8'))
            return { drawing, drawingFile: file }
          }
          await callback({
            figureExport: meta.figureExport, dataManagement:meta.dataManagement,
            folder,
            entry,
            page,
            native,
            get,
            request,
            invoke,
            edit,
            save,
            tools,
            version: browser.version(),
            get meta() {
              return meta
            },
            draw: (args) => edit('draw_chart', { chartType: entry.chartType, ...args }),
            change: (changes) => edit('update_controls', { changes }),
            apply: (operations, tables) => edit('manage_layers', { action: 'apply', operations, tables }),
          })
          assert.deepEqual(errors, [])
        } finally {
          await context.close()
          await bridge?.client.close()
        }
      })
    }
  } finally {
    await browser?.close()
    await rm(dir, { recursive: true, force: true })
  }
}
