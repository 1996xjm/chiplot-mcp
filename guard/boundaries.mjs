import { dictionary, resolve } from '../semantics/resolver.mjs'
import { select, fail } from '../targets/selectors.mjs'
import { history } from '../session/context.mjs'
import { candidates } from '../session/objects.mjs'
import { policy } from './effects.mjs'


function binding(chart, c, layer) {
  if (c.path) {
    if (
      c.id !== undefined ||
      !Array.isArray(c.path) ||
      c.path.length !== 3 ||
      c.path.some((p) => typeof p !== 'string' || p.trim() !== p)
    )
      throw Error('Use one exact ID or path.')
    const r = dictionary(chart).find(
      (r) => r.layer === layer && !r.role && r.path.every((p, i) => p === c.path[i]),
    )
    if (r) return r
    const raw = { id: c.path.join('.'), path: c.path, layer }
    return { ...raw, ...policy(raw) }
  }
  if (!c.id) throw Error('Supply a property.')
  return resolve(chart, c.id, layer)
}

export function protect(name, args, s, features) {
  const chart = s.state.chartType,
    objects = s.objects,
    prior = history(s)
  const fresh=args.baseRevision===s.state.revision
  const requireGuard=()=>{
    if(!['objectRegistry','structuredTargets','agentManagedLayout'].every(k=>features.includes(k))) fail('UNSUPPORTED_CAPABILITY','Upgrade the MCP and native editor together.')
    if(!fresh)fail('REVISION_CONFLICT')
  }
  function locate(kind,property,selector,rows=objects[kind]){
    requireGuard()
    if(!s.state.sharePreview || (['layer','legend'].includes(kind)&&rows.length!==s.state.objectRefs?.layers?.length))fail('TARGET_CHANGED')
    try{return select(rows,selector)}
    catch(e){
      if(!e.code)throw e
      throw Object.assign(e,{scopeInfo:{base:s.base,revision:s.state.revision,property,candidates:candidates(rows),...(rows.length>5&&{total:rows.length,hasMore:true})}})
    }
  }
  if(args.onConflict==='retry_latest'&&(args.placements||args.changes?.length!==1||args.changes.some(c=>c.id==='last'||c.target||c.targets||c.select||(c.op&&c.op!=='set'))))
    throw Error('Only one absolute main style may retry.')
  if(!fresh&&args.onConflict!=='retry_latest')fail('REVISION_CONFLICT')
  if(args.mode&&args.mode!=='draw')requireGuard()
  for(const p of args.placements??[]) {
    if(!features.includes('precisePlacement')) fail('UNSUPPORTED_CAPABILITY')
    if(!p?.target)fail('TARGET_NOT_FOUND')
    locate('legend','placement',{target:p.target})
  }
  function change(c,parent){
    const last=c.id==='last'?s.recent():undefined
    const explicit=c.target!==undefined||c.targets!==undefined||c.select!==undefined
    if(c.id==='last'&&(!last||explicit||parent))fail('TARGET_CONTEXT_EXPIRED')
    if(parent&&explicit)fail('TARGET_SCOPE_CONFLICT')
    let layer=!!parent||explicit||!!last?.target
    let rule
    try {
      rule = binding(chart, last ?? c, layer)
    } catch (e) {
      if (layer || last) throw e
      rule = binding(chart, c, true)
      layer = true
    }
    if (
      !layer &&
      c.path &&
      dictionary(chart).some((r) => r.layer && r.path.every((p, i) => p === c.path[i]))
    ) {
      layer = true
      rule = binding(chart, c, true)
    }
    if(['position','geometry'].includes(rule.effect)||rule.path[1]==='Orientation'||rule.path[1]==='Title text')requireGuard()
    if(!layer){
      if(c.select!==undefined||c.targets!==undefined||c.target!==undefined)fail('TARGET_SCOPE_CONFLICT')
      return
    }
    requireGuard()
    if(last)return
    if(parent)return
    const targets=locate(rule.objectKind,rule.id,c)
    delete c.select
    delete c.target
    delete c.targets
    if(targets.length===1)c.target=targets[0]
    else c.targets=targets
    if(c.op==='copy'){
      if(!c.from)fail('TARGET_NOT_FOUND')
      locate(rule.objectKind,rule.id,{target:c.from})
    }
  }
  const tableRows=objects.table.filter(t=>t.role==='layer')
  const table=(owner,key,rows,op)=>{
    if(owner[key]!==undefined)locate('table',op,{target:owner[key]},rows)
  }
  if(name==='draw_chart'&&(args.sourceId!==undefined||args.mode?.endsWith('refresh')&&args.scope!=='main')){
    const rows=objects.source.filter(t=>!args.mode?.endsWith('refresh')||t.refreshable)
    if(args.sourceId!==undefined)locate('source',args.mode,{target:args.sourceId},rows)
    else if(rows.length>1)fail('DATA_SOURCE_AMBIGUOUS','Specify sourceId.')
  }
  for(const t of args.tables??[])table(t,'targetTableId',t.role==='layer'?tableRows:objects.table.filter(o=>o.role===t.role),'replace')
  const removed=new Set()
  function operation(op){
    requireGuard()
    if('select' in op||'targets' in op)fail('TARGET_SCOPE_CONFLICT')
    if(op.op?.endsWith('_table'))table(op,'tableId',tableRows,op.op)
    else if(op.op&&op.op!=='add'){
      if(!op.layerId)fail('TARGET_NOT_FOUND','Supply layerId.')
      locate('layer',op.op,{target:op.layerId})
      if(removed.has(op.layerId))fail('TARGET_CHANGED')
      if(op.op==='delete')removed.add(op.layerId)
    }
    if(op.source)table(op.source,'tableId',tableRows,op.op??'add')
    for(const c of op.changes??[])change(c,op)
    return [op]
  }
  if (args.operations) {
    const seen = new Map()
    args.operations = args.operations.flatMap(operation)
    for (const op of args.operations) {
      if (op.op !== 'update') continue
      for (const c of op.changes ?? []) {
        const rule = binding(chart, c, true)
        const key = JSON.stringify([op.layerId, rule.path, c.key])
        const value = JSON.stringify([c.value, c.unit])
        if (seen.has(key) && seen.get(key) !== value)
          fail('EDIT_SCOPE_CONFLICT', 'Conflicting settings for one property.')
        seen.set(key, value)
      }
    }
  }
  if (args.layers) args.layers = args.layers.flatMap(operation)
  for (const c of args.changes ?? []) change(c)
  return { objects, history: prior }
}
