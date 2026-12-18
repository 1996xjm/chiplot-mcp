import { FileSession } from "../file-access/permissions.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chartSpec } from "../charts.mjs";
import { packInput, checkRoles } from "../tables.mjs";

const root = await realpath(fileURLToPath(new URL("../examples/",import.meta.url)));
const access=new FileSession().request();
const spec=chartSpec("networkPlot");
const file=root+"/network_example.xlsx";
const tables=[{role:"nodes",file,sheet:"Nodes"},{role:"edges",file,sheet:"Edges"}];

test("one workbook occupies one source, one read and one binary segment",async()=>{
  const {manifest,bytes}=await packInput(access,spec,{tables});
  assert.deepEqual(bytes,await readFile(file));
  assert.deepEqual(manifest.sources,[{name:"network_example.xlsx",format:"xlsx",bytes:bytes.length}]);
  assert.deepEqual(manifest.tables.map(t=>t.source),[0,0]);
  assert.deepEqual(manifest.tables.map(t=>t.sheet),["Nodes","Edges"]);
  const sample="source,target\n001,1";
  const mixed=await packInput(access,spec,{tables:[tables[0],{role:"edges",data:sample}]});
  assert.deepEqual(mixed.manifest.tables.map(t=>t.source),[0,1]);
  assert.equal(mixed.bytes.subarray(bytes.length).toString(),sample);
  assert(!JSON.stringify(mixed.manifest).includes("001,1"));
});

test("role multiplicity, per-chart mappings, repairs and size limits",async()=>{
  for(const t of [[tables[0]],[...tables,tables[0]],[{role:"main"}]])
    assert.throws(()=>checkRoles(spec,t),{code:"TABLE_ROLE_ERROR"});
  assert.throws(()=>checkRoles(spec,[tables[0],{...tables[1],columns:{source:"a",target:"a"}}]),{code:"TABLE_SCHEMA_ERROR"});
  assert.throws(()=>checkRoles(spec,[tables[0],{...tables[1],prepare:{missing:"drop"}}]),{code:"TABLE_REPAIR_ERROR"});
  await assert.rejects(packInput(access,chartSpec("barPlot"),{tables:[{role:"main",data:"a,b\nc,d"}],
    relations:{missingNodes:"add_nodes"}}),{code:"TABLE_REPAIR_ERROR"});
  await assert.rejects(packInput(access,spec,{tables:tables.map(({role})=>({role,data:"x".repeat(2097153)}))}),
    {code:"TABLE_LIMIT_EXCEEDED"});
});
