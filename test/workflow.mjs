import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { definitions, record } from "./metrics.mjs";
import { startClient } from "./client.mjs";


const root = fileURLToPath(new URL("../../../static/xiaochiPlot/", import.meta.url));
const require = createRequire(path.join(root, "vue3/package.json"));
const { chromium } = require("playwright-core");

const output = process.env.CHIPLOT_TEST_OUTPUT;
if (output) await mkdir(output, {recursive:true});
const dir = await mkdtemp(path.join(tmpdir(),"chiplot-native-"));
const workspace = name => path.join(dir, name);
const dist = process.env.CHIPLOT_TEST_DIST || workspace("dist");
if (!process.env.CHIPLOT_TEST_DIST) {
  const {build,vue} = await import("./coverage/inventory/pages.mjs");
  await build({root:vue,configFile:path.join(vue,"vite.config.ts"),build:{outDir:dist},logLevel:"error"});
}
const network=process.argv.includes("--network");
const chartType=network?"networkPlot":"barPlot";
for (const name of ["bar_layers.xlsx"]) {
  await writeFile(workspace(name),await readFile(new URL("../examples/"+name,import.meta.url)));
}
const origin = "https://chiplot.online";
const filename=network?"network_plot.html":"bar_plot.html";
const url=origin+"/"+filename;
const {client} = await startClient(dir,origin,{internal:false});
await mkdir("coverage-report",{recursive:true});
const metrics = await definitions(client);
const legacy = metrics.version === "0.4.5";
const known = !legacy && process.argv.includes("--known");
const trace = [];
let meta;
async function call(name,args={}) {
  const {baseRevision,...rest}=args; const input = baseRevision == null ? args : {base:meta.base,...rest};
  const start = performance.now();
  const result = await client.callTool({name,arguments:input});
  trace.push(record(name,input,result,performance.now()-start));
  const current=result.structuredContent;
  if(!result.isError&&current?.base)meta={...meta,...current,layers:[...(meta?.layers??[]).filter(l=>!current.removed?.includes(l.layerId)),...current.layers??[]]};
  return result;
}
const browser = await chromium.launch({channel:"chrome", headless:true});
const errors = [];
const context = await browser.newContext({viewport:{width:1350,height:832},serviceWorkers:"block"});
const page = await context.newPage();
const run = async (name,args) => {
  const result = await call(name,args);
  if(result.isError) throw new Error(name+" "+result.content[0].text);
  return result;
};
const status = async () => JSON.parse((await run("get_canvas")).content[0].text);
try {
  page.setDefaultTimeout(6500);
  const cdp = await context.newCDPSession(page);
  const {targetInfo} = await cdp.send("Target.getTargetInfo");
  await cdp.send("Browser.setPermission", {permission:{name:"loopback-network"}, setting:"granted", origin,
    browserContextId:targetInfo.browserContextId});
  await context.route("**/*", async route => {
    const req = route.request(), u = new URL(req.url());
    if(req.method()==="GET" && !u.search) {
      if (u.origin === "https://1996xjm.github.io" && u.pathname.endsWith(".css")) return route.fulfill({contentType:"text/css",body:""});
      if (u.origin === origin) {
        if (u.pathname === "/"+filename) return route.fulfill({path:path.join(dist,filename)});
        if (network&&["unweight.glasso_node.tsv","unweight.glasso_edge.tsv"].includes(path.basename(u.pathname)))
          return route.fulfill({path:path.join(root,"data/network",path.basename(u.pathname))});
        if (u.pathname === "/static/xiaochiPlot/chiplot_favicon.ico") return route.fulfill({path:path.join(root,"chiplot_favicon.ico")});
        if (u.pathname === "/static/xiaochiPlot/data/bar_plot_data.tsv") {
          return route.fulfill({path:path.join(root,"data",path.basename(u.pathname))});
        }
        if (/^\/static\/xiaochiPlot\/vue3_dist\/assets\/[\w.-]+\.(css|js)$/.test(u.pathname)) {
          return route.fulfill({path:path.join(dist,"assets",path.basename(u.pathname))});
        }
        if (/\.(ico|png|svg|gif|jpg)$/.test(u.pathname)) return route.fulfill({status:204});
      }
    }
    errors.push(req.method()+" "+u.pathname);
    return route.abort();
  });
  const modules=new Map()
  page.on("response",response=>{
    const file=path.basename(new URL(response.url()).pathname)
    if(/^[\w.-]+\.js$/.test(file))modules.set(file,true)
  })
  const sockets = [];
  const times=new Map()
  page.on('websocket',ws=>{
    sockets.push(ws.url())
    if(process.argv.includes('--geometry'))ws.on('framesent',({payload})=>{
      if(typeof payload!=='string'||!payload.startsWith('{'))return
      const {type,revision,geometry}=JSON.parse(payload)
      if(type==='done'&&geometry&&revision&&!times.has(revision))times.set(revision,geometry.duration)
    })
  })
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",msg=>{if(msg.type()==="error")errors.push(msg.text().slice(0,150))});
  const handle = page.locator(".agent-handle");
  const toggle = page.locator("#plot-workbench-control-toggle");
  async function assertPanel(expanded) {
    await page.locator('#plot-workbench-control-toggle[aria-expanded="'+expanded+'"]').waitFor();
    assert.equal(await toggle.getAttribute("aria-label"), expanded ? "Collapse style panel" : "Expand style panel");
    assert.equal(await page.locator("#control-container.is-collapsed").count(), expanded ? 0 : 1);
  }

  await page.goto(url);
  await handle.waitFor();
  await assertPanel(true);
  assert.deepEqual(sockets,[]);
  const existing=legacy?await status():null;
  if (legacy) await run("list_chart_types");
  const launch = (await run("open_canvas",{chartType,target:"embedded"})).content[0].text;
  assert(launch.startsWith(url+"#chiplot="));
  await page.goto("about:blank"); await page.goto(launch);
  await page.waitForURL(url);
  await assertPanel(false);
  if (legacy) {
    await handle.filter({hasText:existing.instance.name}).waitFor();
  }
  const get=async (name,args)=>JSON.parse((await run(name,args)).content[0].text);
  const start=(await run("get_canvas",{waitMs:5000,detail:"standard"})).structuredContent;
  assert(start.features.includes("semanticControls"),JSON.stringify(start));
  assert.equal(start.revision,0);
  const adapterStats=async()=>{
    const adapters=[...modules.keys()].filter(k=>/^native(Bar|Network)-/.test(k))
    const unrelated=adapters.filter(k=>!k.startsWith(network?"nativeNetwork-":"nativeBar-"))
    const sizes=await Promise.all(adapters.map(name=>readFile(path.join(dist,"assets",name)).then(b=>b.length)))
    const result={adapters,unrelated:unrelated.length,bytes:sizes.reduce((a,b)=>a+b,0)}
    assert.equal(result.unrelated,0)
    return result
  }
  if(legacy) await run("describe_chart",{chartType});
  assert(trace.at(-1).response.tokens<=400)
  async function checkFullDescription() {
    // A full chart contract has prose in controls. Only control catalogs have rows.
    for (const args of [{chartType,detail:"full"},{detail:"full"}]) {
      const description=await get("describe_chart",args)
      assert.equal(description.chartType,chartType)
      assert.equal(typeof description.controls,"string")
      assert(description.groups.length>0)
      assert(!("connectionId" in description))
    }
  }
  if(process.argv.includes('--geometry')){
    await (await import('./geometry-benchmark.mjs')).benchmark({page,run,network,base:start.base,times})
  }else if(network){
    const file=path.resolve("examples/network_example.xlsx")
    const tables=["Nodes","Edges"].map(sheet=>({file,sheet,role:sheet.toLowerCase()}))
    const draw=await run("draw_chart",{base:start.base,tables})
    const networkBounds=(await run('get_canvas',{geometry:'objects'})).structuredContent.geometry
    assert.equal(networkBounds.objects.find(o=>o.kind==='nodes').count,6)
    assert.equal(networkBounds.objects.find(o=>o.kind==='edges').count,7)
    await checkFullDescription()
    const catalog=await get("get_controls",{detail:"full",limit:200})
    assert(catalog.controls.length>0&&catalog.controls.every(c=>c.id))
    const saved=async()=>JSON.parse(await readFile((await run("save_json",{base:meta.base})).content[0].text,"utf8"))
    const positions=(await saved()).layoutNodePositions
    const edit=await run("update_controls",{base:draw.structuredContent.base,changes:[
      {id:"节点颜色",value:"浅蓝色"},{id:"node.size",op:"step",value:1},{id:"edge.width",unit:"pt",value:.75}]})
    assert.equal(edit.structuredContent.revision,2)
    assert.equal(edit.structuredContent.applied[0].id,"node.size")
    const after=await saved()
    assert.equal(after.figureData.node["Point style"].fill.value,"#add8e6")
    assert.equal(after.figureData.link["Link style"]["stroke-width"].value,1)
    assert.deepEqual(after.layoutNodePositions,positions)
    assert.equal((await call("draw_chart",{base:meta.base,mode:"refresh"})).structuredContent.code,"UNSUPPORTED_CAPABILITY")
    assert((await call("manage_layers",{action:"list"})).isError)
    const exported=await run("export_figure",{base:meta.base,outputs:["svg","png","transparent_png","jpg"].map(format=>({format}))})
    assert.equal(exported.content.length,4)
    assert.deepEqual((await saved()).layoutNodePositions,positions)
    assert.deepEqual(errors,[])
    await writeFile("coverage-report/network-0.4.13.json",JSON.stringify({trace,modules:await adapterStats(),controls:catalog.controls.length,positions:"preserved",formats:4},null,2))
    console.log("Network semantic edit and export passed")
  }else{
  let workers=0;
  page.on("worker",()=>workers++);
  const file=workspace("bar_layers.xlsx");
  if (!known) {
    const book=await get("inspect_table",{file});
    if (legacy) {
      await run("inspect_table",{file,sheet:"Groups"});
      await run("get_controls",{group:"Canvas scale",limit:200});
    } else {
      assert.deepEqual(book.sheets[1].columns,["Sample","Treatment","Tissue"]);
      assert.equal(workers,1);
    }
  }
  const main=start.guide?.controls;
  const band=start.guide?.layers[0];
  if (!legacy) assert(main && band);
  const layer={type:"categoryColorBlock",target:"category"};
  const change=(id,value,unit)=>({id,value,unit});
  let revision=0;
  async function edit(name,args) {
    const result=await run(name,{baseRevision:revision,...args});
    assert.equal(meta.revision,++revision);
    if(revision===10&&result.structuredContent.reused)return;
    assert.equal(result.content[0].mimeType,"image/png");
    if(output) await writeFile(path.join(output,"v"+revision+".png"),Buffer.from(result.content[0].data,"base64"));
  }
  const apply=op=>edit("manage_layers",{action:"apply",operations:[op]});
  const modify=(index,op,style={})=>apply({op,layerId:meta.layers[index].layerId,...style});

  // Keep all 12 rounds and their order identical to the original acceptance run.
  await edit("draw_chart",{
    chartType,tables:[
      {role:"main",file,sheet:"Expression",columns:{label:"Sample",value:"Expression"}},
      {role:"layer",file,sheet:"Groups",name:"groups"}
    ],
    layers:[{...layer,name:"Treatment",source:{table:"groups",key:"Sample",columns:["Treatment"]}}],
    changes:[
      change("canvas.width",90,"mm"),
      change("canvas.height",73,"mm")
    ]
  });
  const source=legacy?await get("manage_layers",{action:"list"}):meta;
  assert(source.tables[0].columns.includes("Tissue"));
  await apply({op:"add",...layer,name:"Tissue",source:{tableId:source.tables[0].tableId,key:"Sample",columns:["Tissue"]}});
  assert.equal(workers,legacy?3:known?1:2);
  await modify(0,"update",{colors:{Control:"#3677C5",Treatment:"#D9534F"}});
  if(legacy) await run("manage_layers",{action:"describe",group:"text",limit:200,layerId:meta.layers[0].layerId});
  await modify(0,"update",{changes:[
    change("layer.labels.visible",true),
    change("layer.labels.size",6,"pt")
  ]});
  await modify(1,"hide");
  if(legacy) await run("get_controls",{group:"Orientation",limit:200});
  await edit("update_controls",{changes:[
    change("bar.orientation","horizontal")
  ],onConflict:"retry_latest"});
  await modify(1,"show");
  await modify(0,"delete");
  await edit("restore_revision",{revision:4});
  const saved=await run("save_json",{baseRevision:revision});
  if(legacy) await run("get_preview");
  else assert(meta.sharePreview && meta.revision===9);
  await edit("draw_chart",{chartType,drawingFile:saved.content[0].text});
  await run("create_layout",{baseRevision:revision});
  if(legacy) await run("get_preview");
  else assert(meta.sharePreview && meta.revision===10);
  assert.deepEqual(errors,[]);
  assert.equal(trace.length, legacy?25:known?14:15);
  const calls=trace.reduce((n,t)=>n+t.request.tokens+t.response.tokens,0);
  const report={...metrics,modules:await adapterStats(),toolCalls:trace.length,calls,total:calls+metrics.instructions.tokens+metrics.list.tokens,trace};
  console.log(metrics.version,metrics.instructions,metrics.list,calls,report.total);
  if(!legacy) {
    const baseline=JSON.parse(await readFile(new URL("./baseline.json",import.meta.url)));
    assert(report.total<=5800);
    assert([9,10].includes(trace.filter(t=>t.image).length));
    assert.deepEqual(trace.filter(t=>t.image).map(t=>t.revision),Array.from({length:trace.filter(t=>t.image).length},(_,i)=>i+1));
    for (const {image} of trace.filter(t=>t.image)) assert.equal(Math.max(image.width,image.height),1024);
  }
  if(output) await writeFile(path.join(output,"metrics.json"),JSON.stringify(report,null,2));
  if(!known)await writeFile("coverage-report/metrics-0.4.13.json",JSON.stringify(report,null,2));
  if(process.argv.includes("--transactions")){
    const tasks=await import("./transactions.mjs")
    await tasks.verify({page,file,call,run,trace,layer,meta:()=>meta})
    await checkFullDescription()
  }
  }
} finally {
  await browser.close();
  await client.close();
  await rm(dir,{recursive:true,force:true});
}
