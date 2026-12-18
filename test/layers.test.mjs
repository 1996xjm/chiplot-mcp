import { FileSession } from "../file-access/permissions.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { chartSpec, chartDescription } from "../charts.mjs";
import { checkAction, checkLayerSources, requireLayers, layerInputs, drawLayers } from "../layers.mjs";
import { packInput } from "../tables.mjs";

const access=new FileSession().request();
const spec=chartSpec("barPlot");
const source={table:"groups",key:"Sample",columns:["Treatment"]};
const layer={type:"categoryColorBlock",target:"category",source};
const add={op:"add",...layer};
const file=fileURLToPath(new URL("../examples/bar_layers.xlsx",import.meta.url));
const groups={role:"layer",name:"groups",file,sheet:"Groups"};
const main={role:"main",name:"main",file,sheet:"Expression",columns:{label:"Sample",value:"Expression"}};
const edit={connectionId:crypto.randomUUID(),baseRevision:1,action:"apply",operations:[add],tables:[groups]};
const schema=z.strictObject(layerInputs({connectionId:z.uuid(),baseRevision:z.number().int().nonnegative()}));

test("only registered and capable native charts can accept annotations",()=>{
  assert.equal(chartDescription("networkPlot").layers,undefined);
  assert.equal(chartDescription("barPlot",false).layerGuide,undefined);
  for(const status of [{},{layerManagement:true,chartType:"networkPlot"},{chartType:"barPlot"}])
    assert.throws(()=>requireLayers(status,spec),{code:"LAYER_UNSUPPORTED"});
  assert.throws(()=>requireLayers({chartType:"networkPlot",layerManagement:true},chartSpec("networkPlot")),{code:"LAYER_UNSUPPORTED"});
  requireLayers({layerManagement:true,chartType:"barPlot"},spec);
});

test("actions, pagination, version guards and source references are strict",()=>{
  for(const wrong of [
    {action:"apply",operations:[add]}, {...edit,action:"list"}, {...edit,layerId:crypto.randomUUID()},
    {action:"describe"}, {action:"list",tab:"bad"}, {...edit,action:"validate",baseRevision:undefined},
    {action:"describe",layerType:layer.type,layerId:crypto.randomUUID()},
    {action:"describe",layerType:layer.type,limit:201}, {...edit,onConflict:"retry_latest"},
    {...edit,operations:[{...add,colors:{one:"purple"}}]}
  ]) assert.throws(()=>checkAction(schema.parse(wrong)));
  checkAction(schema.parse(edit));
  checkAction(schema.parse({action:"describe",layerType:layer.type,limit:200}));
  assert.throws(()=>drawLayers.parse([add]));
  for(const bad of [{}, {...source,columns:["Sample"]}, {...source,columns:["Tissue","Treatment"]},
    {...source,tableId:crypto.randomUUID()}, {...source,table:"absent"}])
    assert.throws(()=>checkLayerSources(spec,[{...add,source:bad}],[groups]),{code:"LAYER_SOURCE_ERROR"});
  for(const tables of [[groups,groups],[main],[{...groups,columns:{}}],[groups,{...groups,name:"unused"}]])
    assert.throws(()=>checkLayerSources(spec,[add],tables),{code:"LAYER_SOURCE_ERROR"});
  assert.throws(()=>checkLayerSources(spec,[{...add,target:"row"}],[groups]),{code:"LAYER_UNSUPPORTED"});
  const reuse={...layer,source:{...source,table:undefined,tableId:crypto.randomUUID()}};
  assert.throws(()=>checkLayerSources(spec,[reuse],[main],true),{code:"LAYER_SOURCE_ERROR"});
  checkLayerSources(spec,[{...reuse,op:"add"}]);
});

test("an initial draw reuses its workbook, append only transmits annotation tables",async()=>{
  const tables=[main,groups];
  const input=checkLayerSources(spec,[layer],tables,true);
  const pack=await packInput(access,input,{tables});
  assert.equal(pack.manifest.sources.length,1);
  assert.deepEqual(pack.bytes,await readFile(file));
  const later=checkLayerSources(spec,[add],[groups]);
  const append=await packInput(access,later,{tables:[groups]});
  assert.deepEqual(append.manifest.tables.map(t=>t.role),["layer"]);
  await assert.rejects(packInput(access,later,{tables:[{...groups,file:"../private.xlsx"}]}),{code:"FILE_PATH_INVALID"});
});
