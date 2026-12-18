import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Sources} from '../data-management/sources.mjs'
import {management} from '../data-management/operations.mjs'
import {chartSpec} from '../charts.mjs'
import {layerInputs} from '../layers.mjs'
import {z} from 'zod'
import {packInput} from '../tables.mjs'
import {mkdtemp,writeFile,rename,rm,symlink,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {FileSession} from '../file-access/permissions.mjs'

test('only negotiated, registered management capabilities can be used',()=>{
 const bar=chartSpec('barPlot'),network=chartSpec('networkPlot')
 assert.equal(management({chartType:'barPlot'},bar),undefined)
 assert.equal(management({chartType:'networkPlot',dataManagement:bar.dataManagement},network),undefined)
 assert.equal(management({chartType:'barPlot',dataManagement:{version:1,refresh:true}},bar).replace,false)
})
test('file plans are committed only on success, deduplicate, honor roots and reject a replaced parent',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'cp-source-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const folder=path.join(dir,'data'),file=path.join(folder,'A.csv')
 await mkdir(folder)
 await writeFile(file,'id,x\na,1')
 const registry=new Sources(),spec=chartSpec('barPlot')
 const access=new FileSession({roots:async()=>[]}).request()
 access.stage=registry.stage()
 const packed=await packInput(access,spec,{tables:[{role:'main',file}]})
 const sourceId=packed.manifest.tables[0].sourceId
 const plan={role:'main',targetTableId:randomUUID(),sourceId}
 assert.throws(()=>registry.refresh(plan),{code:'DATA_SOURCE_EXPIRED'})
 const [{fileRef}]=packed.remember()
 assert(!JSON.stringify(packed.manifest).includes(dir))
 const fetch=async source=>packInput({...access,updating:true,stage:registry.stage()},spec,{tables:[source]})
 await writeFile(file+'.new','id,x\na,2')
 await rename(file+'.new',file)
 await assert.rejects(fetch({role:'main',file:{fileRef}}),{code:'FILE_CHANGED'})
 assert.equal((await fetch(registry.refresh(plan))).bytes.toString(),'id,x\na,2')
 await rename(file,file+'.new')
 await symlink(file+'.new',file)
 await assert.rejects(fetch(registry.refresh(plan)))
 await rename(folder,folder+'.old')
 await mkdir(folder)
 await writeFile(file,'id,x\na,3')
 await assert.rejects(fetch(registry.refresh(plan)),{code:'FILE_CHANGED'})
})
test('approval cannot transfer to another file, operation, revision, table or connection',()=>{
 const sources=new Sources(),tableId=randomUUID(),args={connectionId:randomUUID(),baseRevision:4,operations:[{tableId,op:'delete_table'}]}
 function issue(){
   const err={code:'DATA_TABLE_IN_USE',dataInfo:{tableId}}
   sources.authorize(args,Buffer.from('v1'),null,['a'])(err)
   return err.dataInfo.validationId
 }
 const confirmed={...args,operations:[{...args.operations[0],onDependents:'delete_layers'}]}
 const use=(id,req=confirmed,bytes='v1',file='a')=>sources.authorize({...req},Buffer.from(bytes),id,[file])
 const id=issue()
 use(id)
 for(const call of [()=>use(id),()=>use(issue(),confirmed,'v2'),()=>use(issue(),confirmed,'v1','b'),
   ()=>use(issue(),{...confirmed,baseRevision:5}),()=>use(issue(),{...confirmed,connectionId:randomUUID()}),
   ()=>use(issue(),{...confirmed,operations:[{...confirmed.operations[0],tableId:randomUUID()}]}),
   ()=>use(issue(),{...args,onMissingKeys:'drop_rows'})]) assert.throws(call,{code:'DATA_VALIDATION_EXPIRED'})
})
test('strict layer operation shapes reject irrelevant flags and missing inputs',()=>{
 const schema=z.strictObject(layerInputs({connectionId:z.uuid(),baseRevision:z.int()}))
 const tableId=randomUUID()
 for(const op of [{op:'delete_table'},{op:'add_table',table:'a'},{op:'refresh_table',tableId,onDependents:'delete_layers'},
   {op:'rebind',layerId:tableId},{op:'replace_table',tableId,table:'x',key:'a',skipConfirmation:true}])
  assert(!schema.safeParse({action:'apply',operations:[op]}).success)
})
