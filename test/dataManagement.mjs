import assert from 'node:assert/strict'
import {mkdtemp,realpath,rm,readFile,writeFile,rename,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {preview} from '../../../static/xiaochiPlot/vue3/node_modules/vite/dist/node/index.js'
import {startClient} from './client.mjs'
import {vue,requireVue} from './coverage/inventory/pages.mjs'
import {main,block,set,orientation} from './coverage/fixtures/bar.mjs'
import {record} from './metrics.mjs'
const {chromium}=requireVue('playwright-core')
const outDir=process.env.CHIPLOT_TEST_DIST||path.join(vue,'../vue3_dist')
const server=await preview({root:vue,build:{outDir},preview:{host:'127.0.0.1',port:0}})
const site='http://127.0.0.1:'+server.httpServer.address().port
const browser=await chromium.launch({channel:'chrome',headless:true})
const runs=[]
async function session(){
 const dir=await realpath(await mkdtemp(path.join(tmpdir(),'chiplot-data-')))
 const {client,call}=await startClient(dir,site,{countReads:true})
 const page=await browser.newPage({serviceWorkers:'block'})
 const errors=[],trace=[]
 page.on('pageerror',e=>errors.push(e.message))
 let workers=0,packets=0
 page.on('worker',()=>workers++)
 page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    if(typeof payload!=='string') packets++
    else if(payload.includes(dir)) errors.push('local path in manifest')
 }))
 await page.route('**/*',route=>new URL(route.request().url()).origin===site?route.continue():route.fulfill({body:''}))
 const file=path.join(dir,main.file)
 const sample=name=>readFile(new URL('../examples/bar_layers'+(name?'_'+name:'')+'.xlsx',import.meta.url))
 async function save(name){
   await writeFile(file+'.new',await sample(name))
   await rename(file+'.new',file)
 }
 const reads=async()=> (await readFile(path.join(dir,"reads")).catch(()=>[])).length
 let revision=0
 const chartType='barPlot'
 async function run(name,args={},edit=false,code,privateResult=false){
   const count=await reads(),before=workers,segments=packets
   if(name==='draw_chart')args={chartType,...args}
   if(!['get_canvas','open_canvas','inspect_table'].includes(name)) args={baseRevision:revision,...args}
   const start=performance.now()
   const result=await call(name,args)
   const meta=result.structuredContent
   if(privateResult){
     assert(!/Sample|Expression|Treatment|Tissue|Location|S1|Recovery|image\/png/.test(JSON.stringify(result)))
     for(const key of ['sources','tables','layers','dataChanges','issues','validationId','previewPath']) assert(!(key in meta))
   }
   trace.push({...record(name,args,result,performance.now()-start),reads:(await reads())-count,workers:workers-before,packets:packets-segments})
   if(process.env.DEBUG_DATA) console.log(name,args.action??args.mode??'',meta?.revision,meta?.code,meta?.dataChanges)
   assert.equal(result.isError||false,!!code,name+' '+result.content[0]?.text?.slice(0,180)+' '+meta?.code)
   if(code){assert.equal(meta.code,code);return meta}
   if(edit) {revision++;assert.equal(result.content[0].type,privateResult?'text':'image');if(!privateResult)assert.equal(result.content[0].mimeType,'image/png')}
   if(meta?.revision!=null)assert.equal(meta.revision,revision)
   if(args.action==='describe')return JSON.parse(result.content[0].text)
   return name==='save_json'?{...meta,path:result.content[0].text}:meta
 }
 const apply=(operations,tables,policy={},code)=>run('manage_layers',{action:'apply',operations,tables,...policy},!code,code)
 const tables=async()=> (await run('manage_layers',{action:'list_tables'})).tables
 const change=(...changes)=>run('update_controls',{changes},true)
 const refresh=(args={},edit=true,code)=>run('draw_chart',{mode:'refresh',...args},edit,code)
 const groups={role:'layer',name:'Groups',file:main.file,sheet:'Groups'}
 const bars=()=>page.locator('.bar-rect-style').evaluateAll(nodes=>nodes.map(n=>[n.getAttribute('width'),getComputedStyle(n).fill]))
 try {
   await save('')
   const launch=await call('open_canvas',{chartType,target:'embedded'})
   const url=new URL(launch.content[0].text)
   assert(url.origin===site && url.pathname==='/bar_plot.html' && url.hash.startsWith('#chiplot='))
   await page.goto(url.href)
   assert((await run('get_canvas',{waitMs:5000})).dataManagement.refresh)
   const first=await run('draw_chart',{tables:[main]},true)
   const add=await apply(['Treatment','Tissue'].map(name=>({op:'add',...block(name,'Groups')})),[groups])
   const blue=await change(set('bar','Pure color','fill','#3677c5'))
   await apply([{op:'update',layerId:add.layers[0].layerId,colors:{Treatment:'#ff0000'}}],undefined,{},'LAYER_NOT_FOUND')
   const layers=blue.layers
   await apply([{op:'update',layerId:layers[0].layerId,colors:{Treatment:'#ff0000'}}])
   await change(set('yAxis','Text style','text-anchor','middle'))
   const horizontal=await change(orientation('horizontal'))
   const paletteMode=async entry=>{
     const info=await run('manage_layers',{action:'describe',layerId:entry.layerId,group:'Custom color'})
     return Object.fromEntries(info.controls.map(c=>[c.path[2],c.value]))
   }
   const useCustom=await paletteMode(horizontal.layers[1])
   assert.equal(useCustom.switch,false)
   const old=await bars()
   await save('updated')
   await run('inspect_table',{file:{fileRef:first.sources[0].fileRef}},false,'FILE_CHANGED')
   const updated=await refresh()
   assert.equal(updated.dataChanges.updatedTables,2)
   assert.equal(trace.at(-1).reads,1)
   assert.equal(trace.at(-1).workers,1)
   assert.equal(trace.at(-1).packets,1)
   assert.deepEqual(await paletteMode(updated.layers[1]),useCustom,'Unchanged Tissue colors and palette mode')
   assert.notEqual((await bars())[0][0],old[0][0])
   assert.equal((await bars())[0][1],old[0][1])
   assert.equal((await refresh({},false)).changed,false)
   const replaced=await run('draw_chart',{mode:'replace',tables:[{...main,file:file}]},false)
   assert.equal(replaced.changed,false)
   await save('reordered')
   const result=await run('draw_chart',{mode:'replace',tables:[main]},true)
   assert(result.dataChanges.reordered)
   const list=await tables()
   assert.equal(list[1].dependentLayers,2)
   const source={tableId:list[1].tableId,key:'Sample',columns:['Location']}
   await apply([{op:'rebind',layerId:result.layers[1].layerId,source}])
   const files=await run('export_figure',{outputs:[{format:'svg'},{format:'png'}]})
   assert.equal(files.files.length,2)
   const json=await run('save_json')
   const drawing=await readFile(json.path,'utf8')
   for(const token of ['sourceId','fileRef','connectionId','tableId','layerId',dir])assert(!drawing.includes(token))
   assert(drawing.includes('Location') && drawing.includes('#ff0000'))
   await run('restore_revision',{revision:6},true)
   assert.equal((await tables())[1].refreshable,true)
   await run('draw_chart',{drawingFile:{fileRef:json.fileRef}},true)
   await refresh({},false,'DATA_SOURCE_UNBOUND')
   assert.equal(revision,11)
   const unavailable=await run('draw_chart',{mode:'validate_refresh'})
   assert.equal(unavailable.valid,false)
   assert.equal(unavailable.code,'DATA_SOURCE_UNBOUND')
   const renamed={role:'main',data:[['New_ID','New_Value'],['A',10]]}
   await run('draw_chart',{mode:'replace',tables:[renamed]},false,'DATA_SCHEMA_CHANGED')
   await save('')
   await run('draw_chart',{tables:[main,groups],layers:[block('Treatment','Groups'),block('Tissue','Groups')]},true)
   await save('removed')
   const conflict=await refresh({},false,'DATA_RELATION_CONFLICT')
   assert(conflict.validationId && conflict.issues[0].count===1)
   const policy={onMissingKeys:'drop_rows',validationId:conflict.validationId}
   await save('added')
   await refresh(policy,false,'DATA_VALIDATION_EXPIRED')
   await save('removed')
   const preview=await run('draw_chart',{mode:'validate_refresh'})
   assert.equal(preview.valid,false)
   await refresh({...policy,validationId:preview.validationId})
   assert.deepEqual(await readFile(file),await sample('removed'))
   assert.equal((await tables())[1].rows,5)
   const op={op:'delete_table',tableId:(await tables())[1].tableId}
   const blocked=await apply([op],undefined,{},'DATA_TABLE_IN_USE')
   assert.equal(blocked.affectedLayers,2)
   await apply([{...op,onDependents:'delete_layers'}],undefined,{validationId:blocked.validationId})
   assert.equal((await tables()).length,1)
   await save('')
   await refresh()
   await apply([{op:'add_table',table:'Groups',key:'Sample'}],[groups])
   const unused=(await tables())[1]
   assert.equal(unused.dependentLayers,0)
   await save('updated')
   await apply([{op:'refresh_table',tableId:unused.tableId}])
   const current=(await tables())[1]
   assert(current.columns.includes('Location'))
   const added=await apply([{op:'add',...block('Treatment'),source:{tableId:current.tableId,key:'Sample',columns:['Treatment']}}])
   await apply([{op:'hide',layerId:added.layers[0].layerId}])
   await save('remapped')
   const replacement={...groups,sheet:'Metadata'}
   const hidden=await apply([{op:'replace_table',tableId:(await tables())[1].tableId,table:'Groups',key:'ID',columnMap:{Treatment:'Condition'}}],[replacement])
   assert(!hidden.layers[0].visible)
   await save('axis_conflict')
   await change(set('yAxis','Tick','max-value',30))
   const style=await refresh({scope:'main'},false,'DATA_STYLE_CONFLICT')
   assert(style.validationId)
   await refresh({scope:'main',onStyleConflict:'reset',validationId:style.validationId})
   // Workbook-level replacement, scoped refresh and separate source selection.
   await save('')
   await run('draw_chart',{tables:[main,groups],layers:[block('Treatment','Groups')]},true)
   const workbook=(await tables())[0].sourceId
   const newer=path.join(dir,'new.xlsx')
   await writeFile(newer,await sample('updated'))
   const whole={mode:'replace',scope:'source',sourceId:workbook,tables:[{role:'main',file:newer}]}
   const valid=await run('draw_chart',{...whole,mode:'validate_replace'})
   assert(valid.valid && valid.dataChanges.updatedTables===2)
   assert.equal((await tables())[0].sourceId,workbook)
   await run('draw_chart',whole,true)
   assert.equal(trace.at(-1).reads,1)
   const [a,b]=await tables()
   assert(a.sourceId!==workbook && a.sourceId===b.sourceId)
   await writeFile(newer,await sample('added'))
   const partial=await refresh({scope:'main'})
   assert.equal(partial.dataChanges.updatedTables,1)
   assert.deepEqual((await tables()).map(t=>t.rows),[7,6])
   await refresh()
   assert.deepEqual((await tables()).map(t=>t.rows),[7,7])
   await writeFile(newer,await sample('conflict'))
   await refresh({},false,'DATA_RELATION_CONFLICT')
   await writeFile(newer,await sample('remapped'))
   await refresh({},false,'DATA_SCHEMA_CHANGED')
   const other=await apply([{op:'add_table',table:'Groups',key:'Sample'}],[groups])
   const ambiguous=await refresh({},false,'DATA_SOURCE_AMBIGUOUS')
   assert.equal(ambiguous.sourceIds.length,2)
   await save('updated')
   const tableList=await tables()
   const isolated=await refresh({sourceId:tableList.at(-1).sourceId})
   assert.equal(isolated.dataChanges.updatedTables,1)
   assert.notEqual(other.tables[0].tableId,isolated.tables[0].tableId)
   const [_,oldTable,fresh]=await tables()
   const link=isolated.layers[0].layerId
   const remove={op:'delete_table',tableId:oldTable.tableId}
   await apply([{op:'rename',layerId:link,name:'partial'},remove],undefined,{},'DATA_TABLE_IN_USE')
   const detail=await run('manage_layers',{action:'describe_table',tableId:oldTable.tableId})
   assert.equal(detail.tables[0].dependencies[0].name,'Treatment')
   await apply([{op:'rebind',layerId:link,source:{tableId:fresh.tableId,key:'Sample',columns:['Location']}},remove])
   assert.equal((await tables()).length,2)
   // Force an actual PNG failure after native rendering, then verify rollback.
   const snapshot=await bars()
   const baseline=await tables()
   await save('')
   await page.evaluate(()=>{
     const original=HTMLCanvasElement.prototype.toDataURL
     HTMLCanvasElement.prototype.toDataURL=function(){
       HTMLCanvasElement.prototype.toDataURL=original
       return 'data:,'
     }
   })
   await refresh({sourceId:baseline[1].sourceId},false,'DATA_SCHEMA_CHANGED')
   await save('updated')
   const input={role:'main',data:[['Sample','Expression'],...Array.from({length:7},(_,i)=>['S'+(i+1),10+i])]}
   await run('draw_chart',{mode:'replace',tables:[input]},false,'DATA_UPDATE_FAILED')
   assert.deepEqual(await bars(),snapshot)
   assert.deepEqual(await tables(),baseline)
   await run('draw_chart',{mode:'replace',tables:[input]},true)
   await refresh({scope:'main'},false,'DATA_SOURCE_UNBOUND')
   // Two separate confirmations, same revision and exact input. Neither
   // range reset nor filtering is implicit in the other permission.
   await run('draw_chart',{tables:[main,groups],layers:[block('Treatment','Groups')]},true)
   await change(set('yAxis','Tick','max-value',30))
   const changeBoth={mode:'replace',tables:[{role:'main',data:[['Sample','Expression'],['S1',48],['S2',12]]}]}
   const bounds=await run('draw_chart',changeBoth,false,'DATA_STYLE_CONFLICT')
   const reset={...changeBoth,onStyleConflict:'reset'}
   const missing=await run('draw_chart',{...reset,validationId:bounds.validationId},false,'DATA_RELATION_CONFLICT')
   assert(missing.validationId)
   const resultBoth=await run('draw_chart',{...reset,validationId:missing.validationId,onMissingKeys:'drop_rows'},true)
   assert.equal(resultBoth.dataChanges.updatedTables,2)
   assert.equal((await tables())[1].rows,2)
   // Privacy applies to the update, relation errors and table discovery.
   await save('')
   await run('draw_chart',{tables:[main,groups],layers:[block('Treatment','Groups')]},true)
   const panel=page.locator('#agent-panel')
   if(!await panel.isVisible()) await page.locator('.agent-handle').click()
   const sharing=panel.locator('input[type=checkbox]')
   await sharing.uncheck()
   assert.equal((await run('get_canvas')).sharePreview,false)
   await run('manage_layers',{action:'list_tables'},false,'DATA_UPDATE_FAILED',true)
   await save('removed')
   await run('draw_chart',{mode:'refresh'},false,'DATA_RELATION_CONFLICT',true)
   await save('updated')
   await run('draw_chart',{mode:'refresh'},true,undefined,true)
   assert.equal((await run('draw_chart',{mode:'refresh'},false,undefined,true)).changed,false)
   await sharing.check()
   assert((await tables())[1].columns.includes('Location'))
   assert.deepEqual(errors,[])
   runs.push(trace)
 } finally {
   await page.close()
   await client.close()
   await rm(dir,{recursive:true,force:true})
 }
}
try{
 for(let i=0;i<Number(process.env.DATA_SESSIONS??3);i++)await session()
 if(process.env.CHIPLOT_TEST_OUTPUT){
   await mkdir(process.env.CHIPLOT_TEST_OUTPUT,{recursive:true})
   await writeFile(path.join(process.env.CHIPLOT_TEST_OUTPUT,'data.json'),JSON.stringify(runs,null,2))
 }
 console.log('Verified data management sessions',runs.length)
}finally{await browser.close();server.httpServer.close()}
