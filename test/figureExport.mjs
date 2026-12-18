// Three independent stdio + Chromium sessions against the actual Vite preview.
// Browser WebSocket events give phase boundaries, not model billing latency.
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { preview } from '../../../static/xiaochiPlot/vue3/node_modules/vite/dist/node/index.js'
import { startClient } from './client.mjs'
import { vue, requireVue } from './coverage/inventory/pages.mjs'
import { plain, temperature, set } from './coverage/fixtures/bar.mjs'
const { chromium } = requireVue('playwright-core')
const outDir = process.env.CHIPLOT_TEST_DIST || path.join(vue, '../vue3_dist')
const previewServer = await preview({root:vue, build:{outDir}, preview:{host:'127.0.0.1',port:0}})
const site = 'http://127.0.0.1:' + previewServer.httpServer.address().port
const sample = process.env.CHIPLOT_TEST_OUTPUT
const traces = []
const ms = start => Math.round((performance.now()-start)*10)/10
async function session(browser, index) {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(),'chiplot-figure-')))
  const permissions=[]
  const {client,call} = await startClient(dir,site,{measureExport:true,approve:({message})=>{
    permissions.push(message)
    return message.includes(dir)
  }})
  const context = await browser.newContext({serviceWorkers:'block'})
  try {
    const page = await context.newPage()
    const trace = [], errors = []
    let revision = 0, exporting = false, phases
    await context.route('**/*',route=>{
      const u = new URL(route.request().url())
      if(exporting) errors.push('Network request during export')
      if(u.origin===site && route.request().method()==='GET') return route.continue()
      if(u.pathname.endsWith('.css'))return route.fulfill({contentType:'text/css',body:''})
      errors.push('Unexpected external resource')
      return route.abort()
    })
    page.on('pageerror',e=>errors.push(e.message))
    page.on('websocket',ws=>{
      if(new URL(ws.url()).pathname!=='/canvas')return
      ws.on('framesent',({payload})=>{
        if(!exporting || typeof payload!=='string')return
        const {type,id}=JSON.parse(payload)
        if(id!==phases.id)return
        if(type==='figure') phases.push({header:performance.now()})
        if(type==='done') phases.at(-1).done=performance.now()
      })
      ws.on('framereceived',({payload})=>{
        if(!exporting || typeof payload!=='string')return
        const {type,op,id,key}=JSON.parse(payload)
        if(op==='exportFigure') { phases.start=performance.now(); phases.id=id }
        if(type==='figureAck' && key.startsWith(phases.id+':')) phases.at(-1).ack=performance.now()
      })
    })
    async function run(tool,args={},edit=false) {
      const start=performance.now()
      exporting=tool==='export_figure'
      phases=[]
      const r=await call(tool,tool==='open_canvas'||tool==='get_canvas'?args:{...args,baseRevision:revision})
      const elapsed=ms(start)
      const record={tool,ms:elapsed}
      if(exporting) {
        assert(!r.isError,tool+' '+r.structuredContent?.code)
        // Playwright can deliver the last frame after the stdio response.
        for(let n=0;n<100 && !phases.at(-1)?.done;n++)
          await new Promise(resolve=>setTimeout(resolve,5))
        assert(phases.at(-1)?.done)
        exporting=false
        assert.equal(phases.length,args.outputs.length)
        const generated=phases.reduce((n,p,i)=>n+p.header-(phases[i-1]?.ack??phases.start),0)
        const transfer=phases.reduce((n,p)=>n+p.ack-p.header,0)
        // Transfer includes per-chunk hashing, writes and ACKs.
        Object.assign(record,{generateMs:+generated.toFixed(1),transferWriteMs:+transfer.toFixed(1),
          afterDoneMs:+(start+elapsed-phases.at(-1).done).toFixed(1)})
      }
      assert(!r.isError,tool+' '+r.structuredContent?.code)
      if(edit) {
        ++revision
        assert.equal(r.content[0].mimeType,'image/png')
      }
      if(tool!=='open_canvas') assert.equal(r.structuredContent.revision,revision)
      trace.push({...record,revision})
      return r
    }
    const launch=await run('open_canvas',{chartType:'柱状图',target:'embedded'})
    const url=new URL(launch.content[0].text)
    assert(url.origin===site && url.pathname==='/bar_plot.html' && url.hash.startsWith('#chiplot='))
    await page.goto(url.href)
    assert((await run('get_canvas',{waitMs:5000,includeGuide:true})).structuredContent.figureExport.canSave)
    await run('draw_chart',{chartType:'barPlot',...plain(temperature,[
      set('canvas','Canvas scale','width',90,'mm'), set('canvas','Canvas scale','height',60,'mm'),
      set('canvas','Margin','right',8,'mm'), set('yAxis','Text style','offset',12)
    ])},true)
    const change=entry=>run('update_controls',{changes:[entry],onConflict:'retry_latest'},true)
    const anchor=value=>set('yAxis','Text style','text-anchor',value)
    await change(anchor('middle'))
    await change(set('yAxis','Axis','position-type','right'))
    await change(set('bar','Pure color','fill','#3677c5'))
    assert(await page.locator('#svg').evaluate(svg=>{
      const frame=svg.getBoundingClientRect()
      const labels=[...svg.querySelectorAll('#yAxis .tick text')]
      return labels.length>0 && labels.every(el=>getComputedStyle(el).textAnchor==='middle' &&
        el.getBoundingClientRect().right<=frame.right)
    }))
    for(const outputs of [[{format:'svg'}],[{format:'transparent_png',dpi:600}],
      ['svg','png','transparent_png','jpg'].map(format=>({format}))]){
      const file=outputs.length===1 && index===1
        ? {outputPath:path.join(dir,outputs[0].format==='svg'?'Exact.svg':'Exact.png')}
        : {fileName:'七天气温',...(index===1 && {outputDir:dir})}
      const result=await run('export_figure',{...file,outputs})
      if(file.outputPath) assert.equal(result.content[0].text,file.outputPath)
      if(outputs.length===4) assert.equal(path.basename(path.dirname(result.content[0].text)),'七天气温-v4')
      assert.equal(result.content.length,outputs.length)
      for(const f of result.structuredContent.files){
        const b=await readFile(f.path)
        assert.equal(b.length,f.bytes)
        if(sample && index===0 && outputs.length===4){
          await mkdir(sample,{recursive:true})
          await writeFile(path.join(sample,path.basename(f.path)),b)
        }
      }
    }
    await change(anchor('auto'))
    await run('restore_revision',{revision:4},true)
    const saved=await run('save_json')
    const state=JSON.parse(await readFile(saved.content[0].text,'utf8'))
    assert.equal(state.figureData.yAxis['Text style']['text-anchor'].anchorMode,'manual')
    await run('export_figure',{outputs:[{format:'jpg'}]})
    const layout=await run('create_layout')
    const project=new URL(layout.content[0].text).searchParams.get('figureProject')
    const restored=await page.evaluate(id=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('chiplot-figure-layout')
      open.onerror=()=>reject(open.error)
      open.onsuccess=()=>{
        const db=open.result
        const read=db.transaction('projects').objectStore('projects').get(id)
        read.onerror=()=>reject(read.error)
        read.onsuccess=()=>{
          db.close()
          const snapshot=read.result?.layers[0].snapshot
          if(!snapshot) return reject(new Error('Missing layout snapshot'))
          const doc=new DOMParser().parseFromString(snapshot.svg,'image/svg+xml')
          resolve([snapshot.drawing.figureData.yAxis['Text style']['text-anchor'].anchorMode,
            doc.querySelector('#yAxis .tick text')?.getAttribute('text-anchor')])
        }
      }
    }),project)
    assert.deepEqual(restored,['manual','middle'])
    assert.equal(permissions.length,index===1?1:0)
    assert.equal(trace.length,14)
    assert.equal(revision,6)
    assert.deepEqual(errors,[])
    const saves=JSON.parse(await readFile(path.join(dir,'writes.json'),'utf8'))
    assert.equal(saves.length,4)
    trace.filter(item=>item.tool==='export_figure').forEach((item,i)=>{item.storageMs=saves[i]})
    traces.push(trace)
  } finally {
    await context.close()
    await client.close()
    await rm(dir,{recursive:true,force:true})
  }
}
let browser
try {
  browser=await chromium.launch({channel:'chrome'})
  for(let i=0;i<3;i++) await session(browser,i)
  const median=a=>a.sort((x,y)=>x-y)[1]
  const medians=traces[0].map(({tool},i)=>({tool,ms:median(traces.map(t=>t[i].ms))}))
  console.log(medians)
  if(sample)await writeFile(path.join(sample,'export-metrics.json'),JSON.stringify({traces,medians},null,2))
} finally {
  await browser?.close()
  previewServer.httpServer.close()
}
