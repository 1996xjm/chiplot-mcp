import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './agent-behavior/fixture.mjs'
import { remember, history, context } from '../session/context.mjs'
import {select} from '../targets/selectors.mjs'
test('no dialogue or pending clarification state',()=>{
 const {s,edit}=fixture()
 assert.throws(()=>edit({}),{code:'TARGET_AMBIGUOUS'})
 assert.equal(s.pending,undefined)
 assert.throws(()=>edit({target:'L1'},{clarificationId:'old'}),{code:'SCHEMA_UPGRADE_REQUIRED'})
})
test('historical identity and native order',()=>{
 const {s,edit,state}=fixture(['A','B','C'])
 const ctx=edit({target:'L2'})
 remember(s,ctx,ctx.args.changes)
 const rows=s.objects.layer.slice(1)
 assert.deepEqual(select(rows,{select:{order:[2]}}),['L3'])
 assert.deepEqual(select(rows,{target:'L2'}),['L2'])
 assert.deepEqual(context(s).lastSelection,['L2'])
  assert.equal(history(s, Date.now() + 600000).length, 0)
  s.sync({ ...state, sharePreview: false })
  assert.deepEqual(history(s), [])
  s.sync({ connected: false })
  assert.equal(s.active.size, 0)
  assert(!s.objects)
})
