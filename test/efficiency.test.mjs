import assert from "node:assert/strict";
import {select} from "../targets/selectors.mjs"
import {candidates} from "../session/objects.mjs"
import {fixture} from "./agent-behavior/fixture.mjs"
import test from "node:test";
import {search} from "../semantics/resolver.mjs";
import { mkdir, cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chartSpecs, createDirectory, quickGuide } from "../charts.mjs";
import { layerSummary } from "../layers.mjs";
import { compactPage, controlPage } from "../controls.mjs";
import { tableInputs } from "../tables.mjs";
import { startClient } from "./client.mjs";
import { guide as chartGuide } from "../registry/directory.mjs";
import { schemas } from "../schema/public.mjs";
import { definitions, measure } from "./metrics.mjs";
import baseline from "./baseline.json" with {type:"json"};

test("quick guide identifies the optional layer table only on capable editors",()=>{
  const bar=chartSpecs.find(s=>s.chartType==="barPlot");
  assert.equal(chartGuide(bar,["layerManagement"]).layerTable.role,"layer");
  assert.equal(chartGuide(bar,[]).layerTable,undefined);
  assert.equal(chartGuide(chartSpecs.find(s=>s.chartType==="networkPlot")).layerTable,undefined);
});

test("both public save tools distinguish a bare fileName from a complete outputPath",()=>{
  for (const {properties} of [schemas.save_json,schemas.export_figure]) {
    assert.match(properties.fileName.description,/without path or extension/);
    assert.match(properties.outputPath.description,/with extension/);
  }
});

test("exact aliases, search ordering, category, ambiguity and fallback",()=>{
  const [bar,network]=chartSpecs;
  const extra={...bar,chartType:"groupBar",name:"Grouped",nameZh:"分组柱状图",aliases:["bar plot","柱状图"]};
  const index=createDirectory([extra,bar,network]);
  assert.equal(index.resolve(" 柱状图 "),bar.chartType);
  assert.equal(index.resolve(" BAR   CHART "),bar.chartType);
  assert.equal(index.resolve("Network Graph"),network.chartType);
  assert.throws(()=>index.resolve("BAR plot"),e=>e.code==="CHART_AMBIGUOUS" && e.candidates.length===2);
  assert.throws(()=>index.resolve("柱状"),{code:"CHART_NOT_FOUND"});
  assert.equal(index.list({search:"柱状图"}).charts[0].chartType,bar.chartType);
  assert.equal(index.list({search:"节点表",category:"network"}).total,1);
  const huge=quickGuide({...bar,tables:Array(500).fill(bar.tables[0])});
  assert(huge.requiresDescription && measure(huge).bytes<=2048);
});

test("compact controls retain constraints and mark omitted arrays",()=>{
  const c={path:["a","b","c"],type:"option",value:"v",min:1,options:Array(60).fill("v"),enabledBy:[["a","b","switch"]]};
  const page={controls:[c,{type:"palette",value:Array(2000).fill("#123456")}]};
  assert.equal(compactPage(page,{detail:"full"}),page);
  const [option,palette]=compactPage(page).controls;
  assert.equal(option.optionCount,60);
  assert.equal(option.options,undefined);
  assert.equal(option.min,1);
  assert.deepEqual(option.enabledBy,c.enabledBy);
  assert(palette.requiresFull && palette.value===undefined && palette.valueCount===2000);
  const long={controls:Array(60).fill(c),total:80};
  const slice=controlPage(long,{offset:10});
  assert(measure(slice).bytes<=4096);
  assert.equal(slice.nextOffset,10+slice.controls.length);
  assert.equal(controlPage(long,{limit:200}),long);
  for(const key of ["constructor","prototype","__proto__"])
    assert(!tableInputs.tables.safeParse([{role:"main",columns:{[key]:"x"}}]).success);
});

test("metadata prioritizes edited items, stays bounded, respects privacy",()=>{
  const layers=Array.from({length:12},(_,i)=>({name:"组".repeat(60)+i,layerId:crypto.randomUUID()}));
  const tables=layers.map(()=>({tableId:crypto.randomUUID(),columns:Array(50).fill("列".repeat(100))}));
  const args={layers,layerInfo:{tables},priority:{layers:[11],tables:[11]}};
  assert.deepEqual(layerSummary({...args,sharePreview:false}),{});
  const meta=layerSummary({...args,sharePreview:true});
  assert(meta.layers.includes(layers[11]));
  assert.equal(meta.tables[0].tableId,tables[11].tableId);
  assert(meta.hasMoreLayers && meta.hasMoreTables && measure(meta).bytes<=2048);
  assert(meta.layers.length<=8 && meta.tables.length<=4 && meta.tables[0].columns.length<=12);
});

test("SDK budgets at 2, 20, 100, 300 and 500 registered charts",async t=>{
  // Load actual SDK schemas in fresh processes with isolated registry fixtures.
  const root=fileURLToPath(new URL("../",import.meta.url));
  const dir=await mkdtemp(path.join(tmpdir(),"chiplot-scale-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const pkg=JSON.parse(await readFile(path.join(root,"package.json")));
  await symlink(path.join(root,"node_modules"),path.join(dir,"node_modules"),"dir");
  for (const name of ["package.json",...pkg.files.filter(n=>n!=="examples")])
    await cp(path.join(root,name),path.join(dir,name),{recursive:true});
  const source=await readFile(path.join(root,"charts.mjs"),"utf8");
  const scaling=[];
  let initial,guide;
  for (const count of [2,20,100,300,500]) {
    const fixtures=Array.from({length:count-2},(_,i)=>({
      ...chartSpecs[0],chartType:"examplePlot"+i,name:"example "+i,nameZh:"示例"+i,
      semanticSets:["set"+i],layers:[{type:"test"+i,target:"axis"}],aliases:["alias "+i],tables:[{...chartSpecs[0].tables[0],requiredColumns:["field"+i],prepare:{["rule"+i]:["x"]}}],
      repairs:{["repair"+i]:["y"]},relations:[{type:"sameColumns",id:i}]
    }));
    const heap=process.memoryUsage().heapUsed
    const t0=performance.now()
    const index=createDirectory([...chartSpecs,...fixtures])
    const indexMs=performance.now()-t0
    const heapDelta=process.memoryUsage().heapUsed-heap
    const t1=performance.now()
    for(let i=0;i<50;i++)index.list({search:"bar"})
    const directoryMs=(performance.now()-t1)/50
    const t2=performance.now()
    for(let i=0;i<50;i++)search("barPlot","纵轴的刻度字号")
    const lookupMs=(performance.now()-t2)/50
    const modified=source.replace("registered.map","registered.concat("+JSON.stringify(fixtures)+").map");
    await writeFile(path.join(dir,"charts.mjs"),modified);
    const started=performance.now();
    const {client,call}=await startClient(undefined,undefined,{internal:false,server:path.join(dir,"server.mjs")});
    try {
      const startup=performance.now()-started;
      const metrics=await definitions(client);
      initial??=metrics;
      assert.equal(Object.keys(metrics.tools).length,14);
      assert.deepEqual(metrics.instructions,initial.instructions);
      assert(metrics.instructions.tokens<=300 && metrics.list.tokens<=3500);
      assert(metrics.instructions.bytes<=Math.min(1500,baseline.instructions.bytes*0.5));
      assert(metrics.list.bytes<=Math.min(14500,baseline.list.bytes*0.8,initial.list.bytes*1.05));
      const compact=(await call("describe_chart",{chartType:"柱形图"})).content[0].text;
      guide??=compact;
      assert.equal(compact,guide);
      assert(measure(compact).bytes<=2048);
      assert(JSON.parse(compact).controls.includes("bar.orientation"));
      assert(measure(compact).tokens<=200);
      const names=new Set();
      let offset=0;
      do {
        const result=(await call("list_chart_types",{offset})).content[0].text;
        assert(measure(result).bytes<=4096);
        const page=JSON.parse(result);
        assert.equal(page.total,count);
        assert(page.charts.length<=20);
        for(const c of page.charts) names.add(c.chartType);
        assert(!page.nextOffset || page.nextOffset>offset);
        offset=page.nextOffset;
      } while(offset);
      assert.equal(names.size,count);
      const launch=await call("open_canvas",{chartType:" bar   plot ",target:"embedded"});
      assert(launch.content[0].text.startsWith("https://chiplot.online/bar_plot.html#chiplot="));
      assert.equal((await call("open_canvas",{chartType:"/bar_plot.html"})).structuredContent.code,"CHART_NOT_FOUND");
      assert.equal((await call("get_canvas",{waitMs:10})).structuredContent.connected,false);
      assert((await call("get_canvas",{waitMs:10001})).isError);
      const at=performance.now()
      const {s}=fixture(Array.from({length:count},(_,i)=>'Group '+i))
      const registerMs=performance.now()-at
      const bench=fn=>{const t=performance.now();for(let i=0;i<100;i++)fn();return (performance.now()-t)/100}
      const oneMs=bench(()=>select(s.objects.layer,{select:{order:[1]}}))
      const allMs=bench(()=>select(s.objects.layer,{select:{all:true}}))
      const candidateMs=bench(()=>candidates(s.objects.layer))
      const contextBytes=Buffer.byteLength(JSON.stringify(s.objects))
      s.sync({connected:false})
      assert(!s.objects&&!s.active.size&&!s.versions.size)
      scaling.push({count,registerMs,oneMs,allMs,candidateMs,contextBytes,released:true,startup,indexMs,heapDelta,directoryMs,lookupMs,bytes:metrics.list.bytes,tokens:metrics.list.tokens,guide:measure(guide).bytes});
      console.log(scaling.at(-1))
    } finally { await client.close(); }
  }
  await mkdir(path.join(root,"coverage-report"),{recursive:true})
  await writeFile(path.join(root,"coverage-report/scaling.json"),JSON.stringify(scaling,null,2))
});
