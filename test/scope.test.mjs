import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from './agent-behavior/fixture.mjs'
test('duplicate names do not affect identity',()=>{
 const {s,edit}=fixture(['A','A','B','C'])
 const ids=selector=>edit(selector).args.changes.map(c=>s.short(c.layerId))
 assert.deepEqual(ids({select:{order:[2,4]}}),['L2','L4'])
 assert.deepEqual(ids({select:{all:true,visible:true,count:2}}),['L1','L2'])
 assert.deepEqual(ids({select:{all:true,visible:false,exclude:['L4']}}),['L3'])
 assert.deepEqual(ids({targets:['L2','L1']}),['L2','L1'])
 for(const bad of [{},{select:{}},{select:{all:true,count:3}},{targets:['L2','L2']},{target:'L9'},{target:'L1',select:{order:[1]}},{select:{order:[0]}},{select:{order:[1,1]}},{select:{all:true,exclude:['L5']}}])assert.throws(()=>ids(bad))
})
