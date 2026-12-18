import {requireVue} from './coverage/inventory/pages.mjs'
import {fileURLToPath} from 'node:url'
const x=requireVue('xlsx')
const base=fileURLToPath(new URL('../examples/bar_layers',import.meta.url))
const previous=x.readFile(base+'.xlsx')
for(const name of ['updated','reordered','added','removed','conflict','remapped','axis_conflict']){
  const [main,groups]=['Expression','Groups'].map(s=>x.utils.sheet_to_json(previous.Sheets[s],{header:1}))
  const out=x.utils.book_new()
  if(name==='updated'){
    main[1][1]=27
    groups[2][1]='Recovery'
    groups.forEach((row,i)=>row.push(i?(i%2?'A':'B'):'Location'))
  }
  if(name==='reordered'){
    main.push(main.splice(1,1)[0])
    groups.forEach(row=>row.reverse())
    main.forEach(row=>row.reverse())
  }
  if(name==='added'){main.push(['S7',20,'Recovery','Stem']);groups.push(['S7','Recovery','Stem'])}
  if(name==='removed')main.pop()
  if(name==='conflict')groups.push(['S1','Different','Leaf'],['S8','Recovery','Stem'])
  if(name==='remapped'){
    main[0]=['ID','Score','Condition','Organ']
    groups[0]=['ID','Condition','Organ']
  }
  if(name==='axis_conflict')main[1][1]=48
  const sheets=[[main,name==='remapped'?'Measurements':'Expression'],[groups,name==='remapped'?'Metadata':'Groups']]
  if(name==='reordered')sheets.reverse()
  for(const [rows,key] of sheets)x.utils.book_append_sheet(out,x.utils.aoa_to_sheet(rows),key)
  x.writeFile(out,base+'_'+name+'.xlsx')
}
