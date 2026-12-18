import { verify } from "./snapshot.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startClient } from "./client.mjs";


const root = fileURLToPath(new URL("../../../static/xiaochiPlot/", import.meta.url));
const require = createRequire(path.join(root, "vue3/package.json"));
const { chromium } = require("playwright-core");
const dist = process.env.CHIPLOT_TEST_DIST || path.join(root, "vue3_dist");
const output = process.env.CHIPLOT_TEST_OUTPUT;
if (output) await mkdir(output, {recursive:true});
const dir = await mkdtemp(path.join(tmpdir(),"chiplot-native-"));
const workspace = name => path.join(dir, name);
const chartType = "networkPlot";
for (const name of ["network_example.xlsx","network_missing.xlsx"]) {
  await writeFile(workspace(name),await readFile(new URL("../examples/"+name,import.meta.url)));
}
const origin = "https://chiplot.online";
const url = origin + "/network_plot.html";
const {client,call} = await startClient(dir,origin);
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
const screenshot = async name => {
  if (output) await page.screenshot({path:path.join(output,name+".png"),animations:"disabled"});
};
try {
  page.setDefaultTimeout(6500);
  const cdp = await context.newCDPSession(page);
  const {targetInfo} = await cdp.send("Target.getTargetInfo");
  await cdp.send("Browser.setPermission", {permission:{name:"loopback-network"}, setting:"granted", origin,
    browserContextId:targetInfo.browserContextId});
  let layerUrl;
  await context.route("**/*", async route => {
    const req = route.request(), u = new URL(req.url());
    if(req.method()==="GET" && (!u.search || u.href===layerUrl)) {
      if (u.origin === "https://1996xjm.github.io" && u.pathname.endsWith(".css")) return route.fulfill({contentType:"text/css",body:""});
      if (u.origin === origin) {
        if (u.pathname === "/network_plot.html") return route.fulfill({path:path.join(dist,"network_plot.html")});
        if (u.pathname === "/static/xiaochiPlot/chiplot_favicon.ico") return route.fulfill({path:path.join(root,"chiplot_favicon.ico")});
        if (["unweight.glasso_node.tsv","unweight.glasso_edge.tsv"].includes(path.basename(u.pathname))) {
          return route.fulfill({path:path.join(root,"data/network",path.basename(u.pathname))});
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
  const sockets = [];
  page.on("websocket",ws=>sockets.push(ws.url()));
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",msg=>{if(msg.type()==="error")errors.push(msg.text().slice(0,150))});
  const handle = page.locator(".agent-handle");
  const drawer = page.locator("#agent-panel");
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
  const state = await status();
  const launch = (await run("open_canvas",{chartType,target:"embedded"})).content[0].text;
  assert(launch.startsWith(url+"#chiplot="));
  await page.goto("about:blank");
  await page.goto(launch);
  await handle.filter({hasText:state.instance.name}).waitFor();
  await assertPanel(false);
  assert.equal(page.url(),url);
  const start=await status();
  assert.equal(start.chartType,chartType);
  assert.equal(start.protocol,3);
  assert.equal(start.multiTable,true);
  assert.equal(start.revision,0);
  let workers=0, revision=0;
  page.on("worker",()=>workers++);
  const book = (file="network_example.xlsx")=>[{role:"nodes",file,sheet:"Nodes"},{role:"edges",file,sheet:"Edges"}];
  const inspect = async tables => JSON.parse((await run("inspect_table",{chartType,tables})).content[0].text);
  const draw = args=>({chartType,baseRevision:revision,...args});
  const edit = async (name,args)=>{
    const now=Date.now();
    const result=await run(name,{baseRevision:revision,...args});
    assert.equal(result.content[0].mimeType,"image/png");
    assert.equal(result.structuredContent.revision,++revision);
    console.log(name,"v"+revision, Date.now()-now,"ms");
    return result;
  };
  const save = async ()=>{
    const file=(await run("save_json",{baseRevision:revision})).content[0].text;
    return {drawingFile:file,drawing:JSON.parse(await readFile(file,"utf8"))};
  };
  const workbook=await run("inspect_table",{chartType,tables:book()});
  const report=JSON.parse(workbook.content[0].text);
  const [nodeFile,edgeFile]=workbook.structuredContent.sources;
  assert.equal(nodeFile.fileRef,edgeFile.fileRef);
  assert.equal(report.valid,true,JSON.stringify(report));
  assert.deepEqual(report.relations,{checked:14,missing:0});
  assert.equal(workers,1);
  const plotted=await edit("draw_chart",draw({tables:book({fileRef:nodeFile.fileRef})}));
  assert.deepEqual(plotted.structuredContent.sources,workbook.structuredContent.sources);
  assert.equal(workers,2);
  await screenshot("network");
  const initial=await save();
  const tables=initial.drawing.originalData.mainDataArr;
  assert.match(tables[0].fileData,/\n001\t[^\n]+\n1\t/);
  assert.match(tables[1].fileData,/\nedge_1\t001\t/);
  const positions=initial.drawing.layoutNodePositions;
  assert.equal(positions.length,6);
  const controls=JSON.parse((await run("get_controls",{limit:200,detail:"full"})).content[0].text).controls;
  verify("networkPlot",controls);
  const changes=[
    {path:["node","Point style","fill"],value:"#2378ab"},
    {path:["node","Point style","size"],value:75},
    {path:["link","Link style","stroke-width"],value:0.75,unit:"pt"}
  ];
  for(const change of changes) assert(controls.some(c=>c.path.join()===change.path.join()),change.path.join());
  await edit("update_controls",{changes});
  assert.deepEqual((await save()).drawing.layoutNodePositions,positions);
  const broken=book("network_missing.xlsx");
  const invalid=await inspect(broken);
  assert.equal(invalid.valid,false);
  assert.deepEqual(invalid.issues.flatMap(i=>i.rows).sort((a,b)=>a-b),[9,10]);
  const reject=async (tables,code)=>{
    const result=await call("draw_chart",draw({tables}));
    assert(result.isError);
    assert.equal(result.structuredContent.code,code);
    assert.equal((await status()).revision,revision);
    return result;
  };
  const failure=await reject(broken,"TABLE_RELATION_ERROR");
  assert.deepEqual(failure.structuredContent.issues,invalid.issues);
  assert.doesNotMatch(JSON.stringify([failure,invalid]),/"[GH]"/);
  await drawer.locator("details").waitFor();
  assert.match(await drawer.locator("details").textContent(),/· G/);
  await drawer.locator("input[type=checkbox]").uncheck();
  await page.waitForTimeout(100);
  const hidden=await call("draw_chart",draw({tables:broken}));
  assert(hidden.isError && !hidden.structuredContent.issues);
  assert((await call("inspect_table",{chartType,tables:book()})).isError);
  await drawer.locator("input[type=checkbox]").check();
  await page.waitForTimeout(100);
  await edit("draw_chart",draw({tables:broken,relations:{missingNodes:"add_nodes"}}));
  assert.equal((await save()).drawing.layoutNodePositions.length,8);
  await edit("restore_revision",{revision:2});
  assert.deepEqual((await save()).drawing.layoutNodePositions,positions);
  await edit("draw_chart",draw({drawingFile:initial.drawingFile}));
  assert.deepEqual((await save()).drawing.layoutNodePositions,positions);
  const download = async () => {
    const layout = await run("create_layout",{baseRevision:(await status()).revision});
    const id = new URL(layout.content[0].text).searchParams.get("figureProject");
    return page.evaluate(id => new Promise((resolve,reject) => {
      const db = indexedDB.open("chiplot-figure-layout");
      db.onerror = () => reject(db.error);
      db.onsuccess = () => {
        const request = db.result.transaction("projects").objectStore("projects").get(id);
        request.onsuccess = () => resolve({id,layer:request.result.layers[0].id,...request.result.layers[0].snapshot});
        request.onerror = () => reject(request.error);
        db.result.close();
      };
    }), id);
  };

  const {id,layer,svg,drawing}=await download();
  assert.deepEqual(drawing.layoutNodePositions,positions);
  assert.deepEqual(drawing.originalData.mainDataArr,tables);
  assert.match(svg,/<svg/);
  const editor=await context.newPage();
  layerUrl=url+"?figureProject="+id+"&figureLayer="+layer;
  await editor.goto(layerUrl);
  const restored=editor.locator('#svg g[fill="currentColor"] > g');
  await restored.first().waitFor({timeout:5000});
  const nodes=await restored.evaluateAll(list=>list.map(item=>{
    const {id,x,y}=item.__data__;
    return {id,x,y};
  }));
  assert.deepEqual(nodes.map(n=>n.id),["001","1","C","D","E","F"]);
  assert.deepEqual(nodes.map(n=>[n.x,n.y]),positions.map(p=>p.slice(0,2)));
  assert.equal(await editor.locator(".agent-handle").count(),0);
  await editor.close();
  assert.equal((await status()).revision,revision);
  const source={role:"nodes",data:[["id"],[" 001 "],[1],["C"]]};
  const target={role:"edges",data:"source,target\n001,1\n1,privateValue\n001,1"};
  await reject([source,target],"TABLE_RELATION_ERROR");
  await reject([{role:"nodes",data:"id\na\n a "},target],"TABLE_KEY_ERROR");
  await reject([source,{role:"edges",data:"id,source,target\n,001,1"}],"TABLE_KEY_ERROR");
  await reject([source,{...target,columns:{source:"bad",target:"target"}}],"TABLE_SCHEMA_ERROR");
  await edit("draw_chart",draw({tables:[target,source],relations:{missingNodes:"drop_edges"}}));
  assert.match((await save()).drawing.originalData.mainDataArr[1].fileData,/edge_1\t001\t1\nedge_3\t001\t1/);
  const other=workspace("other");
  await mkdir(other);
  const second=path.join(other,"network_example.xlsx");
  await writeFile(second,await readFile(workspace("network_example.xlsx")));
  await edit("draw_chart",draw({tables:[book()[0],book(second)[1]],changes}));
  assert.deepEqual((await save()).drawing.layoutNodePositions,positions);
  await writeFile(workspace("two.tsv"),"to\tweight\tfrom\n001\t0.3\t1");
  await edit("draw_chart",draw({tables:[book()[0],{role:"edges",file:"two.tsv",columns:{source:"from",target:"to"}}]}));
  assert.match((await save()).drawing.originalData.mainDataArr[1].fileData,/id\tsource\ttarget\tweight\nedge_1\t1\t001\t0.3/);
  const prior=await save();
  const invalidChanges=await call("draw_chart",draw({tables:book(),changes:[...changes,{...changes[1],value:-10}]}));
  assert(invalidChanges.isError);
  assert.deepEqual((await save()).drawing.layoutNodePositions,prior.drawing.layoutNodePositions);
  if (await drawer.isVisible()) await handle.click();
  const selector='#svg g[fill="currentColor"] > g > path';
  const node=page.locator(selector).first();
  const box=await node.boundingBox();
  await page.mouse.move(box.x+box.width/2, box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+60,box.y+55,{steps:16});
  await page.mouse.up();
  await page.waitForTimeout(3900);
  assert.equal((await status()).revision,++revision);
  const moved=(await save()).drawing.layoutNodePositions;
  assert.notDeepEqual(moved,prior.drawing.layoutNodePositions);
  const exportNetwork=async outputs=>{
    const result=await run("export_figure",{baseRevision:revision,outputs});
    assert.equal(result.structuredContent.revision,revision);
    const svg=await readFile(result.content[0].text,"utf8");
    assert.match(svg,/<svg/);
    return svg;
  };
  const both=[{format:"svg"},{format:"png",dpi:600}];
  const vector=await exportNetwork(both);
  assert.deepEqual((await save()).drawing.layoutNodePositions,moved);
  assert.equal(vector,await exportNetwork(both));
  await edit("update_controls",{changes});
  assert.deepEqual((await save()).drawing.layoutNodePositions,moved);
  await edit("update_controls",{changes:[{path:["link","Link style","distance"],value:120}]});
  assert.notDeepEqual((await save()).drawing.layoutNodePositions,moved);
  const big=[
    {role:"nodes",data:[["id"],...Array.from({length:2000},(_,i)=>[i])]},
    {role:"edges",data:[["source","target"],...Array.from({length:5000},(_,i)=>[i%2000,(i+1+Math.floor(i/2000))%2000])]}
  ];
  await edit("draw_chart",draw({tables:big}));
  assert.equal((await save()).drawing.layoutNodePositions.length,2000);
  assert.equal(await page.locator(selector).count(),2000);
  assert(Buffer.byteLength(await exportNetwork([{format:"svg"}]))>256*1024);
  assert.deepEqual(errors,[]);
  console.log("Network launch, worker reuse, mapping, private errors, repairs, history, JSON, layout and request isolation passed");
} catch(error) {
  console.error(errors.slice(0,5),await handleText());
  async function handleText(){return page.locator(".agent-handle").textContent({timeout:500}).catch(()=>"");}
  throw error;
} finally {
  await browser.close();
  await client.close();
  await rm(dir,{recursive:true,force:true});
}
