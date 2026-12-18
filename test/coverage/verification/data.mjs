import assert from 'node:assert/strict'
import path from 'node:path'
import {copyFile, readFile} from 'node:fs/promises'
import {main,block,set} from '../fixtures/bar.mjs'
import {mcp} from '../inventory/pages.mjs'

export function dataChecks(s) {
  const file='refresh.xlsx', dest=path.join(s.folder,file)
  const version=name=>copyFile(path.join(mcp,'examples','bar_layers'+name+'.xlsx'),dest)
  const table={role:'layer',file,name:'groups',sheet:'Groups'}
  const list=async()=> (await s.get('manage_layers',{action:'list_tables'})).tables
  const refresh=(opts={})=>s.draw({mode:'refresh',...opts})
  const start=async()=>{
    await version('')
    await s.draw({tables:[{...main,file}]})
  }
  const error=async(name,args,code)=>{
    const revision=s.meta.revision
    const r=await s.request(name,{baseRevision:revision,...args})
    assert(r.isError && r.structuredContent.code===code,r.structuredContent.code)
    assert.equal((await s.get('get_canvas')).revision,revision)
    return r.structuredContent
  }
  const add=()=>s.apply([{op:'add_table',table:'groups',key:'Sample'}],[table])
  const attach=()=>s.apply(['Treatment','Tissue'].map(name=>({op:'add',...block(name,'groups')})),[table])
  return [
    ['source.lifecycle','operation','layers',['layers.source.load','layers.source.refresh','layers.source.delete'],async()=>{
      await start()
      await add()
      const unused=(await list())[1]
      assert.equal(unused.dependentLayers,0)
      assert.equal((await s.save()).drawing.originalData.metaDataArr.length,1)
      await version('_updated')
      await s.apply([{op:'refresh_table',tableId:unused.tableId}])
      const next=(await list())[1]
      assert(next.columns.includes('Location'))
      await s.apply([{op:'delete_table',tableId:next.tableId}])
      assert.equal((await s.native()).data.metaDataArr.length,0)
      await add()
      assert.equal((await list()).length,2)
    }],
    ['source.bindings','operation','layers',['layers.source.dependencies','layers.source.replace','layers.source.rebind'],async()=>{
      await start()
      await attach()
      const id=(await list())[1].tableId
      const d=await s.get('manage_layers',{action:'describe_table',tableId:id})
      assert.equal(d.tables[0].dependencies.length,2)
      await version('_remapped')
      await s.apply([{op:'replace_table',tableId:id,table:'groups',key:'ID',columnMap:{Treatment:'Condition',Tissue:'Organ'}}],[{...table,sheet:'Metadata'}])
      const [a,b]=s.meta.layers
      await s.apply([{op:'rebind',layerId:b.layerId,source:{tableId:s.meta.tables[0].tableId,key:'ID',columns:['Condition']}}])
      const state=await s.native()
      assert.deepEqual(state.layer.layerList.map(l=>l.layerDataColumns),[[1],[1]])
      assert.deepEqual(state.layer.layerList.map(l=>l.layerName),[a.name,b.name])
    }],
    ['source.workbook','operation','actions',['data.refresh','data.refresh.workbook','data.replace.preserveStyles'],async()=>{
      await start()
      await attach()
      await s.change([set('bar','Bar color','S1','#2468ac'),set('yAxis','Text style','text-anchor','middle')])
      await version('_updated')
      await refresh()
      assert.equal(s.meta.dataChanges.updatedTables,2)
      const snapshot=await s.native()
      assert(snapshot.data.mainDataArr[0].fileData.includes('27') && snapshot.data.metaDataArr[0].fileData.includes('Recovery'))
      const noChange=await s.invoke('draw_chart',{chartType:'barPlot',mode:'refresh',baseRevision:s.meta.revision})
      assert.equal(noChange.structuredContent.changed,false)
      await version('_reordered')
      await s.draw({mode:'replace',tables:[{...main,file}]})
      assert.equal((await s.native()).figure.bar['Bar color'].S1.value,'#2468ac')
      const rendered=await s.page.locator('.bar-rect-style').evaluateAll(b=>b.map(n=>getComputedStyle(n).fill))
      assert.equal(rendered.at(-1),'rgb(36, 104, 172)')
      assert.equal((await s.native()).figure.yAxis['Text style']['text-anchor'].value,1)
    }],
    ['source.conflicts','operation','actions',['data.validate.relations','data.rollback','data.validate.styleCompatibility'],async()=>{
      await start()
      await attach()
      await s.change([set('yAxis','Tick','max-value',30)])
      const before=await s.native()
      await version('_axis_conflict')
      const args={mode:'refresh',chartType:'barPlot'}
      const style=await error('draw_chart',args,'DATA_STYLE_CONFLICT')
      assert(style.validationId)
      await version('_removed')
      const bytes=await readFile(dest)
      const conflict=await error('draw_chart',args,'DATA_RELATION_CONFLICT')
      assert.deepEqual((await s.native()).data,before.data)
      assert.deepEqual((await s.native()).figure,before.figure)
      await refresh({onMissingKeys:'drop_rows',validationId:conflict.validationId})
      assert.equal((await list())[1].rows,5)
      assert.deepEqual(await readFile(dest),bytes)
    }]
  ]
}
