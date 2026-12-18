import {verify} from "./snapshot.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { set } from "./controls.mjs";
import { startClient } from "./client.mjs";


const root = fileURLToPath(new URL("../../../static/xiaochiPlot/", import.meta.url));
const require = createRequire(path.join(root, "vue3/package.json"));
const { chromium } = require("playwright-core");
const dist = process.env.CHIPLOT_TEST_DIST || path.join(root, "vue3_dist");
const output = process.env.CHIPLOT_TEST_OUTPUT;
if (output) await mkdir(output, {recursive:true});
const dir = await mkdtemp(path.join(tmpdir(),"chiplot-native-"));
const workspace = name => path.join(dir, name);
const chartType = "barPlot";
for (const name of ["bar_layers.xlsx"]) {
  await writeFile(workspace(name),await readFile(new URL("../examples/"+name,import.meta.url)));
}
const origin = "https://chiplot.online";
const url = origin + "/bar_plot.html";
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
        if (u.pathname === "/bar_plot.html") return route.fulfill({path:path.join(dist,"bar_plot.html")});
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
  assert.equal(start.layerManagement,true);
  const main = { role:"main",name:"expr",file:"bar_layers.xlsx",sheet:"Expression",columns:{label:"Sample",value:"Expression"} };
  const annotation = { role:"layer",name:"groups",file:main.file,sheet:"Groups" };
  const def = (name,table = "expr") => ({type:"categoryColorBlock",target:"category",name,source:{table,key:"Sample",columns:[name]}});
  const treatment = def("Treatment"), tissue=def("Tissue");
  const read = async args => JSON.parse((await run("manage_layers",args)).content[0].text);
  const list = () => read({action:"list"});
  const describe = args => read({action:"describe",limit:200,...args});
  let layers=[], png;
  const edit = async (name,args) => {
    const started = performance.now();
    const result = await run(name,{baseRevision:revision,...args});
    const next = result.structuredContent;
    assert.equal(next.revision,revision+1);
    assert.deepEqual(result.content.map(i=>i.mimeType),["image/png"]);
    layers=next.layers;
    assert(Array.isArray(layers));
    revision=next.revision;
    png=result.content[0].data;
    if(output) await writeFile(path.join(output,"layer-v"+revision+".png"),Buffer.from(png,"base64"));
    console.log(name,revision,layers.map(l=>l.name+" "+l.axis+(l.visible?"":" hidden")).join(", "), Math.round(performance.now()-started),"ms");
    return result;
  };
  const apply = (operations,tables) => edit("manage_layers",{action:"apply",operations,tables});
  const update = (i,changes) => ({op:"update",layerId:layers[i].layerId,changes});
  const op = (i,op) => ({op,layerId:layers[i].layerId});
  const save = async () => {
    const result = await run("save_json",{baseRevision:revision});
    const name = result.content[0].text;
    return { drawing:JSON.parse(await readFile(name,"utf8")),drawingFile:name };
  };
  const blocks = axis => page.locator('#svg rect[class^="color-block-rect-color-block-of-'+axis+'Axis-"]');
  const stats = (drawing,axis="x") => drawing.layer.layerStatistic["color block of "+axis+"Axis"];
  const empty = await list();
  assert.deepEqual(empty.layers,[]);
  assert.equal(empty.supported[0].axis,"x");
  const defaults = await describe({layerType:treatment.type,target:"category"});
  verify("barPlot",JSON.parse((await run("get_controls",{detail:"full",limit:200})).content[0].text).controls);
  verify("categoryColorBlock",defaults.controls);
  assert(defaults.controls.find(c=>c.path[2]==="height").preferredUnit==="mm");
  assert(defaults.controls.find(c=>c.path[2]==="font-size").preferredUnit==="pt");
  const firstDraw=await edit("draw_chart",{chartType,tables:[main],layers:[treatment]});
  const [{fileRef}]=firstDraw.structuredContent.sources;
  assert.match(fileRef,/^f_/);
  assert.equal(workers,1);
  assert.equal(await blocks("x").count(),3);
  const first = await save();
  assert.equal(first.drawing.originalData.metaDataArr.length,1);
  assert(!first.drawing.originalData.metaDataArr[0].fileData.includes("Tissue"));
  const stale = layers[0].layerId;
  const fromFile=await apply([{op:"add",...def("Tissue","groups")}],[{...annotation,file:{fileRef}}]);
  assert.deepEqual(fromFile.structuredContent.sources,[{tableIndex:0,fileRef}]);
  assert.equal(layers.length,2);
  assert.equal((await read({action:"list",search:"tissue"})).layers[0].name,"Tissue");
  assert.equal((await read({action:"list",limit:1})).nextOffset,1);
  assert.equal(await blocks("x").count(),7);
  assert.notEqual(layers[0].layerId,stale);
  assert.equal((await call("manage_layers",{action:"describe",layerId:stale})).structuredContent.code,"LAYER_NOT_FOUND");
  const old = await describe({layerId:layers[0].layerId,group:"Custom color"});
  const color = (reply,key) => reply.controls.find(c=>c.path[2]===key).value;
  await apply([{...op(0,"update"),colors:{Control:"#3677C5"}}]);
  const savedColor = await describe({layerId:layers[0].layerId,group:"Custom color"});
  assert.equal(color(savedColor,"Treatment"),color(old,"Treatment"));
  assert.equal(color(savedColor,"Control"),"#3677c5");
  await apply([update(0,[set("block","text","switch",true),set("block","text","font-size",6,"pt")])]);
  const v4=await save();
  assert.equal(stats(v4.drawing)[0].controlData.block.text["font-size"].value,8);
  const png4=png;
  await apply([op(1,"hide")]);
  assert.equal(await blocks("x").count(),3);
  const direction = value => edit("update_controls",{changes:[set("bar","Orientation","type",value)]});
  await direction("horizontal");
  assert(layers.every(l=>l.axis==="y"));
  assert.equal(await blocks("y").count(),3);
  await apply([op(1,"show")]);
  assert.equal(await blocks("y").count(),7);
  const geometry = await page.evaluate(() => {
    const right = Math.max(...Array.from(document.querySelectorAll('#svg rect[class*="color-block-rect"]'),r=>r.getBoundingClientRect().right));
    const titles = Array.from(document.querySelectorAll('#svg text[class*="legend-title-text-color-block"]'),r=>r.getBoundingClientRect().left);
    const labels = Array.from(document.querySelectorAll('#svg text[class*="color-block-text"]'),t=>t.getAttribute("transform"));
    return {separated: titles.length === 2 && Math.min(...titles)>right, labels};
  });
  assert(geometry.separated);
  assert(geometry.labels.length===3 && geometry.labels.every(t=>t.includes("-90")));
  const y=await save();
  assert.equal(stats(y.drawing,"y")[0].controlData.block.block.position.value,"right");
  await apply([op(0,"delete")]);
  assert.equal(layers[0].name,"Tissue");
  assert.equal((await list()).tables.length,2);
  await edit("restore_revision",{revision:4});
  assert.equal(png===png4,true,"history PNG differs");
  const v9=await save();
  assert(!JSON.stringify(v9.drawing).includes("layerId"));
  assert.equal(revision,9);
  await edit("draw_chart",{chartType,drawingFile:v9.drawingFile});
  assert.equal(png===png4,true,"restored JSON PNG differs");
  assert.equal(revision,10);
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
  assert.equal(drawing.layer.layerList.length,2);
  assert.match(svg,/color-block-rect/);
  const editor=await context.newPage();
  layerUrl=url+"?figureProject="+id+"&figureLayer="+layer;
  await editor.goto(layerUrl);
  await editor.locator('#svg rect[class^="color-block-rect-"]').first().waitFor({timeout:5000});
  assert.equal(await editor.locator('#svg rect[class^="color-block-rect-"]').count(),7);
  await editor.close();
  assert.equal((await status()).revision,10);

  const layerTable = data => ({ role:"layer",name:"groups",data });
  const add = {op:"add", ...def("Treatment","groups")};
  const query = (data,action="validate") => ({
    action,baseRevision:revision,tables:[layerTable(data)],operations:[add]
  });
  const reject = async (name, args, code) => {
    const before = await page.locator("#svg").evaluate(svg => svg.querySelector("#maingroup")?.innerHTML);
    const response = await call(name,args);
    assert(response.isError, "expected failure: "+code);
    assert.equal(response.structuredContent.code,code,response.content[0].text);
    assert.equal((await status()).revision,revision);
    assert.equal((await run("get_preview")).content[0].data===png,true);
    assert.equal(before===await page.locator("#svg").evaluate(svg => svg.querySelector("#maingroup")?.innerHTML),true,"live SVG changed on "+code);
    return response;
  };
  const bad="Sample,Treatment\n\nS1,A\nS1,B\nUnreportedID,C\n,D";
  const report=await read(query(bad));
  assert.equal(report.valid,false);
  assert(!JSON.stringify(report).includes("UnreportedID"));
  assert.deepEqual(report.issues.map(i=>[i.type,i.rows]),[
    ["DUPLICATE_KEY",[4]],["MISSING_REFERENCE",[5]],["EMPTY_KEY",[6]]
  ]);
  assert((await drawer.textContent()).includes("UnreportedID"));
  const invalid=await reject("manage_layers",query(bad,"apply"),"LAYER_RELATION_ERROR");
  assert(!JSON.stringify(invalid).includes("UnreportedID"));
  const secondary=await read({...query("Sample,Treatment,Tissue\nS1,Control,Leaf\n\nS2,Treatment,"),
    operations:[add,{op:"add",...def("Tissue","groups")}]});
  assert.equal(secondary.valid,false);
  assert.deepEqual(secondary.issues.map(i=>[i.column,i.rows]),[["Tissue",[4]]]);
  const partial="Sample,Treatment\nS4,B\nS1,A\nS3,A";
  assert.equal((await read(query(partial))).valid,true);
  assert.equal((await list()).tables.length,2);
  const badBatch={action:"apply",baseRevision:revision,operations:[op(0,"hide"),
    {...op(1,"rename"),name:"not committed"},update(1,[set("block","block","height",-4)])]};
  await reject("manage_layers",badBatch,"LAYER_CONTROL_ERROR");
  assert.deepEqual((await list()).layers,layers);
  await reject("manage_layers",{...badBatch,operations:[{...op(0,"update"),colors:{Unknown:"#abcdef"}}]},"LAYER_CONTROL_ERROR");
  await reject("manage_layers",{...badBatch,operations:[op(0,"delete"),op(0,"show")]},"LAYER_NOT_FOUND");
  await reject("manage_layers",{...badBatch,baseRevision:revision-1},"REVISION_CONFLICT");
  await reject("manage_layers",{...badBatch,connectionId:crypto.randomUUID()},"CONNECTION_CHANGED");
  await reject("manage_layers",{...query(partial,"apply"),operations:[{...add,source:{...add.source,key:"missing"}}]},"LAYER_SOURCE_ERROR");
  await reject("manage_layers",{...query(partial,"apply"),operations:[{...add,type:"unknownLayer"}]},"LAYER_UNSUPPORTED");
  const oldId=layers[0].layerId;
  await apply([op(0,"delete"),{...op(1,"rename"),name:"New Tissue"},update(1,[
    set("block","block","height",3,"mm"), set("block","block","stroke-width",0.5,"pt"),
    set("color","Color gradient","switch",true),set("color","Color gradient","reverse",true),
    set("legend","Legend title","text","Tissue legend"),set("legend","Text style","font-size",6,"pt")
  ])]);
  const changed=stats((await save()).drawing)[0];
  assert(Math.abs(changed.controlData.block.block.height.value-3*96/25.4)<0.0001);
  assert(Math.abs(changed.controlData.block.block["stroke-width"].value-2/3)<0.0001);
  assert.equal(changed.controlData.legend["Legend title"].text.value,"Tissue legend");
  assert.equal(layers[0].name,"New Tissue");
  assert.equal((await blocks("x").first().getAttribute("fill")).startsWith("url("),true);
  assert.equal((await call("manage_layers",{action:"describe",layerId:oldId})).structuredContent.code,"LAYER_NOT_FOUND");
  const loaded=(await list()).tables.find(t=>t.columns.includes("Tissue"));
  await apply([{...add,source:{tableId:loaded.tableId,key:"Sample",columns:["Treatment"]}}]);
  assert.equal((await list()).tables.length,2);
  assert.equal(await blocks("x").count(),7);
  assert.equal(new Set(await blocks("x").evaluateAll(rs=>rs.map(r=>r.getAttribute("class")))).size,2);
  await apply([add],[layerTable(partial)]);
  assert.equal(layers.length,3);
  assert.equal(await blocks("x").count(),10);
  assert.equal((await list()).tables.length,3);
  const previousWorkers=workers;
  await edit("draw_chart",{chartType,tables:[annotation,main],layers:[treatment,def("Tissue","groups")]});
  assert.equal(workers,previousWorkers+1);
  assert.equal((await list()).tables.length,2);
  const saved=await save();
  await direction("horizontal");
  await direction("vertical");
  const switched=stats((await save()).drawing);
  assert.deepEqual(switched.map(s=>s.categoryColorList),stats(saved.drawing).map(s=>s.categoryColorList));
  assert.equal(await blocks("x").count(),7);
  await edit("draw_chart",{chartType,tables:[main],layers:[treatment,tissue]});
  assert.deepEqual((await list()).tables.map(t=>t.columns),[["Sample","Treatment","Tissue"]]);
  assert.equal(await blocks("x").count(),7);
  const assertStacked=async axis=>{
    const offsets=await blocks(axis).evaluateAll((rects,axis)=>{
      const ranges=rects.map(r=>r.getBoundingClientRect()).map(box=>axis==="x"?[box.top,box.bottom]:[box.left,box.right]);
      return Array.from(new Map(ranges).entries()).sort(([a],[b])=>a-b);
    },axis);
    assert.equal(offsets.length,2);
    assert(offsets[0][1]<offsets[1][0],"Bands overlap after a thickness or visibility change");
  };
  await apply([update(0,[set("block","block","height",8,"mm")])]);
  await assertStacked("x");
  await apply([op(0,"hide"),update(0,[set("block","block","height",12,"mm")])]);
  await apply([op(0,"show")]);
  await assertStacked("x");
  await direction("horizontal");
  await apply([update(0,[set("block","block","width",15,"mm")])]);
  await assertStacked("y");
  const batchDraw = (data,options={}) => ({chartType,baseRevision:revision,
    tables:[{role:"main",name:"expr",data,columns:main.columns,...options}],layers:[treatment]});
  const agg = "Sample,Expression,Treatment\nA,1,First\nA,3,First\nB,4,Second";
  await reject("draw_chart", batchDraw(agg.replace("3,First","3,Other"),{prepare:{duplicates:"mean"}}),"LAYER_RELATION_ERROR");
  await edit("draw_chart",batchDraw(agg+"\nC,NA,Omitted",{prepare:{duplicates:"mean",missing:"drop"}}));
  assert.equal(await blocks("x").count(),2);
  assert.equal(await page.locator("#svg .bar-rect-style").count(),2);
  await edit("draw_chart",batchDraw("Sample,Expression,Treatment\n1,1,First\n2,2,Second"));
  assert.equal(await blocks("x").count(),2);
  const numeric=await save();
  await edit("draw_chart",{chartType,drawingFile:numeric.drawingFile});
  assert.equal(await blocks("x").count(),2);
  await reject("draw_chart",batchDraw("Sample,Expression,Treatment\n001,1,A\n1,2,B"),"TABLE_SCHEMA_ERROR");
  await reject("draw_chart",{chartType,baseRevision:revision,
    tables:[{role:"main",data:"Sample,Expression\n001,12\n2,11"}, layerTable("Sample,Treatment\n1,A")],
    layers:[def("Treatment","groups")]},"LAYER_RELATION_ERROR");
  for (const [i,alter] of [
    d=>d.layer.layerList[0].layerType="unregistered",
    d=>d.layer.layerList[0].layerDataFlieKey="missing.tsv",
    d=>d.layer.layerList[0].layerDataColumns=[203],
    d=>stats(d)[0].controlData.block.text["font-size"].value="wrong",
    d=>d.originalData.metaDataArr[0].fileData+="\n9\tBad"
  ].entries()) {
    const data=structuredClone(numeric.drawing);
    alter(data);
    await writeFile(workspace("corrupt.json"),JSON.stringify(data));
    await reject("draw_chart",{chartType,baseRevision:revision,drawingFile:"corrupt.json"},
      ["LAYER_UNSUPPORTED","LAYER_SOURCE_ERROR","LAYER_SOURCE_ERROR","LAYER_CONTROL_ERROR","LAYER_RELATION_ERROR"][i]);
  }
  console.log("Atomic failures, validation, table reuse, physical units, numeric keys, aggregation and malformed snapshots passed");


  const geometryChanges=[set("canvas","Canvas scale","width",90,"mm"), set("canvas","Canvas scale","height",75,"mm")];
  await edit("draw_chart",{chartType,tables:[main],layers:[treatment,tissue],changes:geometryChanges});
  const fixed=(await save()).drawing.figureData.canvas["Canvas scale"];
  assert(Math.abs(fixed.width.value-90*96/25.4)<0.0001);
  assert(Math.abs(fixed.height.value-75*96/25.4)<0.0001);
  await reject("draw_chart",{chartType,baseRevision:revision,tables:[main],layers:[treatment,tissue],
    changes:[...geometryChanges,set("canvas","Margin","bottom",0,"mm")]},"LAYER_LAYOUT_ERROR");
  const attached={role:"layer",file:"standalone.csv",name:"groups"};
  await writeFile(workspace(attached.file),partial);
  await apply([add],[attached]);
  assert.equal(await blocks("x").count(),10);
  // Compare the native file-picker path with Agent submission for the
  // identical values. Both use the native layer handler and renderer.
  await edit("draw_chart",{chartType,tables:[main]});
  assert.equal(await blocks("x").count(),0);
  assert.equal((await list()).tables.length,0);
  const contents="Sample\tTreatment\nS1\tControl\nS2\tControl\nS3\tTreatment\nS4\tTreatment\nS5\tTreatment\nS6\tControl";
  const click=selector=>page.locator(selector).first().evaluate(el=>el.click());
  await toggle.click();
  await page.evaluate(tsv => {
    window.showOpenFilePicker=async()=>[{getFile:async()=>new File([tsv],"groups.tsv")}];
  },contents);
  await click("#load-data-box .cuIcon-roundadd");
  await page.locator(".layer-file-row-name-box").filter({hasText:"groups.tsv"}).waitFor({state:"attached"});
  const loadedFile=await list();
  assert.deepEqual(loadedFile.tables.map(t=>t.columns),[["Sample","Treatment"]]);
  assert.equal(loadedFile.layers.length,0);
  assert.equal(loadedFile.revision,++revision);
  await click("#add-layer-btn");
  await page.waitForFunction(()=>document.querySelector("#layer-data-choose-box select")?.selectedOptions[0]?.text==="color block of xAxis");
  await click("#layer-data-table-box input");
  await click(".layer-data-choose-btn-box .mybutton");
  await blocks("x").first().waitFor({state:"attached"});
  const manual=await list();
  assert.equal(manual.layers.length,1);
  assert.equal(manual.revision,++revision);
  layers=manual.layers;
  const manualFile=await save();
  const nativeStat=stats(manualFile.drawing)[0];
  const rects = () => blocks("x").evaluateAll(rs => rs.map(r => r.outerHTML));
  const manualSvg=await rects();
  await click(".layer-row-name-box");
  const groupPage=await describe({layerId:layers[0].layerId,group:"Custom color"});
  assert.equal(groupPage.revision,revision);
  assert.equal(groupPage.controls.filter(c=>c.type==="color").length,2);
  assert(!JSON.stringify(groupPage).includes("S1"));
  const limited=await describe({layerId:layers[0].layerId,limit:1});
  assert.equal(limited.nextOffset,1);
  const next=await describe({layerId:layers[0].layerId,offset:limited.nextOffset});
  assert.equal(next.controls.length+1,limited.total);
  png=(await run("get_preview")).content[0].data;
  await reject("manage_layers",{action:"apply",baseRevision:revision,
    operations:[op(0,"hide"),update(0,[set("block","block","height",-1)])]},"LAYER_CONTROL_ERROR");
  assert.equal(await page.locator(".layer-row-box.is-selected").count(),1);
  // Failure after installing a different drawing must also restore UI state.
  await reject("draw_chart",{chartType,baseRevision:revision,tables:[main],layers:[treatment,tissue],
    changes:[...geometryChanges,set("canvas","Margin","bottom",0,"mm")]},"LAYER_LAYOUT_ERROR");
  assert.equal(await page.locator(".layer-row-box.is-selected").count(),1);
  await apply([{...op(0,"update"),colors:{Treatment:"#D9534F"}}]);
  assert.equal((await blocks("x").nth(1).getAttribute("fill")).toUpperCase(),"#D9534F");
  assert.equal(await page.locator(".layer-row-box.is-selected").count(),1);
  const selectedId=layers[0].layerId;
  await click(".layer-row-box .cuIcon-deletefill");
  const conflict=await call("manage_layers",{action:"apply",baseRevision:revision,operations:[op(0,"hide")]});
  assert.equal(conflict.structuredContent.code,"REVISION_CONFLICT");
  const crossed=await call("update_controls",{baseRevision:revision,onConflict:"retry_latest",changes:[set("bar","Orientation","type","horizontal")]});
  assert.equal(crossed.structuredContent.code,"REVISION_CONFLICT");
  assert.equal((await list()).revision,++revision);
  assert.equal((await list()).layers.length,0);
  assert.equal((await call("manage_layers",{action:"describe",layerId:selectedId})).structuredContent.code,"LAYER_NOT_FOUND");
  await edit("draw_chart",{chartType,drawingFile:manualFile.drawingFile});
  assert.deepEqual(await rects(),manualSvg);
  await edit("draw_chart",{chartType,tables:[main,layerTable(contents.replaceAll("\t",","))],
    layers:[{...def("Treatment","groups"),name:"color block of xAxis",changes:[
      set("block","block","y",0),set("legend","Position","x",nativeStat.legendDragData.x),
      set("legend","Position","y",nativeStat.legendDragData.y)
    ]}]});
  const agentFile=await save();
  assert.deepEqual(stats(agentFile.drawing),stats(manualFile.drawing));
  assert.deepEqual(agentFile.drawing.layer.layerList,manualFile.drawing.layer.layerList);
  assert.deepEqual(agentFile.drawing.originalData,manualFile.drawing.originalData);
  assert.deepEqual(await rects(),manualSvg);
  console.log("Native manual add vs Agent SVG/JSON, selected layer edit, intervening deletion and version guards passed");
  const checkbox=drawer.locator('input[type=checkbox]');
  if(!await drawer.isVisible()) await handle.click();
  await checkbox.uncheck();
  assert.equal((await status()).sharePreview,false);
  const privateList=await list();
  assert(privateList.supported.length);
  assert(!privateList.tables && !privateList.layers);
  assert.equal((await describe({layerType:"categoryColorBlock"})).source,"defaults");
  const denied=await call("manage_layers",{action:"describe",layerId:layers[0].layerId});
  assert(denied.isError);
  const invalidPrivate=await read(query(bad));
  assert(!invalidPrivate.valid && !invalidPrivate.issues);
  const local=await run("manage_layers",query("Sample,Treatment\nS2,PrivateGroup","apply"));
  assert.equal(local.structuredContent.revision,++revision);
  assert.equal(local.content[0].type,"text");
  assert(!local.structuredContent.layers);
  for (const result of [denied,invalidPrivate,privateList,local]) {
    assert(!/PrivateGroup|UnreportedID|Treatment|Control|S2|Sample|image\/png/.test(JSON.stringify(result)));
  }
  await checkbox.check();
  assert.equal((await list()).layers.length,2);
  assert.equal((await status()).versions.length,12);
  const preReload=await list();
  await page.reload();
  await handle.filter({hasText:"v"+revision}).waitFor();
  await handle.click();
  await drawer.locator("option[value='"+state.instance.id+"']").waitFor({state:"attached"});
  await drawer.locator("select").selectOption(state.instance.id);
  await drawer.getByRole("button",{name:"连接",exact:true}).click();
  await drawer.getByRole("button",{name:"断开连接"}).waitFor();
  const reconnected=await list();
  assert.equal(reconnected.revision,revision);
  assert.notEqual(reconnected.connectionId,preReload.connectionId);
  assert.notEqual(reconnected.layers[0].layerId,preReload.layers[0].layerId);
  assert.notEqual(reconnected.tables[0].tableId,preReload.tables[0].tableId);
  assert.equal(await blocks("x").count(),4);
  console.log("Privacy off, local add, latest session restore, re-pair and ephemeral identifiers passed");
  assert.deepEqual(errors,[]);
  console.log("First draw, two layers, style, orientation, history, JSON, layout and network isolation passed");
} catch(error) {
  console.error(errors.slice(0,5),await handleText(),await page.locator(".agent-dock").textContent({timeout:500}).catch(()=>""));
  await screenshot("failure");
  async function handleText(){return page.locator(".agent-handle").textContent({timeout:500}).catch(()=>"");}
  throw error;
} finally {
  await browser.close();
  await client.close();
  await rm(dir,{recursive:true,force:true});
}
