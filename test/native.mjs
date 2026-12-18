import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm, readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startClient } from "./client.mjs";
import { checkControlTools, set } from "./controls.mjs";

const root = fileURLToPath(new URL("../../../static/xiaochiPlot/", import.meta.url));
const require = createRequire(path.join(root, "vue3/package.json"));
const { chromium } = require("playwright-core");
const xlsx = require("xlsx");
const dist = process.env.CHIPLOT_TEST_DIST || path.join(root, "vue3_dist");
const output = process.env.CHIPLOT_TEST_OUTPUT;
if (output) await mkdir(output, {recursive:true});
const dir = await mkdtemp(path.join(tmpdir(),"chiplot-native-"));
const workspace = name => path.join(dir, name);
const workbook = xlsx.utils.book_new();
xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet([
  ["Label","Score"], ["Plum",23], ["Orange",32], ["Apple",18]
]), "bars");
xlsx.writeFile(workbook, workspace("example.xlsx"));
const origin = "https://chiplot.online";
const url = origin + "/bar_plot.html";
const {client,call} = await startClient(dir,origin);
const other = await startClient(dir,origin);
const browser = await chromium.launch({channel:"chrome", headless:true});
const errors = [];
const context = await browser.newContext({viewport:{width:1350,height:832},serviceWorkers:"block"});
const page = await context.newPage();
const run = async (name,args) => {
  const result = await call(name,args);
  assert(!result.isError,name + " " + result.content[0].text);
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
  let dataGate;
  await context.route("**/*", async route => {
    const req = route.request(), u = new URL(req.url());
    if(req.method()==="GET" && !u.search) {
      if (u.origin === "https://1996xjm.github.io" && u.pathname.endsWith(".css")) return route.fulfill({contentType:"text/css",body:""});
      if (u.origin === origin) {
        if (u.pathname === "/bar_plot.html") return route.fulfill({path:path.join(dist,"bar_plot.html")});
        if (u.pathname === "/static/xiaochiPlot/chiplot_favicon.ico") return route.fulfill({path:path.join(root,"chiplot_favicon.ico")});
        if (u.pathname === "/static/xiaochiPlot/data/bar_plot_data.tsv") {
          if (dataGate) await dataGate;
          return route.fulfill({path:path.join(root,"data/bar_plot_data.tsv")});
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
  const disconnect = drawer.getByRole("button",{name:"断开连接"});
  await page.goto(url);
  await handle.waitFor();
  await assertPanel(true);
  assert.equal(await page.locator("#svg .bar-rect-style").count(),12);
  assert.equal(await drawer.isVisible(),false);
  assert.deepEqual(sockets,[]);
  await page.waitForFunction(() => [...document.querySelectorAll("#svg .bar-rect-style")].every(bar => !bar.parentElement.__transition));
  await screenshot("ordinary");
  await handle.click();
  const state = await status();
  await drawer.locator("option[value='"+state.instance.id+"']").waitFor({state:"attached"});
  assert.equal((await status()).connected,false);
  await drawer.locator("select").selectOption(state.instance.id);
  await drawer.getByRole("button",{name:"连接",exact:true}).click();
  await disconnect.waitFor();
  await assertPanel(true);
  const start = await status();
  assert(start.connectionId);
  const temperatures = [["日期","最高气温"],["12月10日",22.0],["12月11日",18.6],["12月12日",22.2],
    ["12月13日",23.4],["12月14日",23.3],["12月15日",19.5],["12月16日",19.4]];
  const csv = temperatures.map(row=>row.join(",")).join("\r\n");
  const chart = {chartType:"barPlot",baseRevision:0};
  const inline = await run("draw_chart",{...chart,tables:[{role:"main",data:temperatures}],changes:[]});
  assert.deepEqual(inline.content.map(item=>item.mimeType),["image/png"]);
  assert.equal(inline.structuredContent.revision,1);
  assert.equal(await page.locator("#svg .bar-rect-style").count(),7);
  for (const [date] of temperatures.slice(1)) await page.locator("#svg").getByText(date,{exact:true}).waitFor();
  assert.deepEqual(await readdir(dir),["example.xlsx"]);
  const fromCsv = await run("draw_chart",{...chart,baseRevision:1,tables:[{role:"main",data:"\uFEFF"+csv}]});
  assert.deepEqual(fromCsv.content,inline.content);
  assert.deepEqual(await readdir(dir),["example.xlsx"]);
  const saved = await run("save_json",{baseRevision:2});
  const snapshot = JSON.parse(await readFile(saved.content[0].text,"utf8"));
  assert.equal(snapshot.originalData.mainDataArr[0].fileData,temperatures.map(row=>row.join("\t")).join("\n"));
  await writeFile(workspace("weather.csv"),csv);
  const fromFile = await run("draw_chart",{...chart,baseRevision:2,tables:[{role:"main",file:"weather.csv"}]});
  assert.deepEqual(fromFile.content,inline.content);
  assert.deepEqual((await run("get_preview")).content,inline.content);
  for (const data of ["日期,最高气温\n昨日,10\n昨日,2", [["x","y"],["a",null]], "x,y\na,invalid"]) {
    assert((await call("draw_chart",{...chart,baseRevision:3,tables:[{role:"main",data}]})).isError);
    assert.equal((await status()).revision,3);
  }
  const prepared = await run("draw_chart",{...chart,baseRevision:3,
    tables:[{role:"main",data:[["id","v","extra"],["A",null,"x"],["B",0,"y"],["B",2,"z"]],
    columns:{label:"id",value:"v"},prepare:{missing:"drop",duplicates:"mean"}}],
    changes:[set("bar","Pure color","fill","#148777")]});
  assert.deepEqual(prepared.structuredContent.summary,{rows:3,dropped:1,bars:1,duplicates:"mean"});
  assert.equal(prepared.structuredContent.revision,4);
  const restored = await run("restore_revision",{baseRevision:4,revision:1});
  assert.deepEqual(restored.content,inline.content);
  console.log("Seven-day inline rows, CSV text and file yield identical PNGs. No implicit export. Mapping, preparation and restore passed");
  // No implicit get_canvas. A restore, redraw or another Agent edit is never a manual style.
  const exportRequests = []
  const track = req => exportRequests.push(req.method())
  page.on("request",track)
  const batch = await run("export_figure",{baseRevision:5,
    outputs:["svg","png","transparent_png","jpg"].map(format=>({format}))})
  page.off("request",track)
  assert.deepEqual(exportRequests,[])
  assert.equal(batch.structuredContent.revision,5)
  for(const f of batch.structuredContent.files) assert.equal((await readFile(f.path)).length,f.bytes)
  assert.equal(batch.content.length,4)
  const absolute = {onConflict:"retry_latest",changes:[set("bar","Pure color","fill","#118855")]};
  for (const baseRevision of [3,4]) {
    const conflict = await call("update_controls",{baseRevision,...absolute});
    assert.equal(conflict.structuredContent.code,"REVISION_CONFLICT");
    assert.equal(conflict.structuredContent.revision,5);
  }
  let last = restored.structuredContent;
  for (let i=0; i<10; i++) {
    const result = await run("update_controls",{baseRevision:last.revision,connectionId:last.connectionId,
      onConflict:"retry_latest",changes:[set("xAxis","Text style","rotate",i)]});
    assert.equal(result.structuredContent.revision,last.revision+1);
    assert.equal(result.structuredContent.connectionId,start.connectionId);
    assert.equal(result.content[0].mimeType,"image/png");
    last = result.structuredContent;
  }
  assert.equal(last.revision,15);
  assert.equal((await call("update_controls",{...absolute,baseRevision:14})).structuredContent.code,"REVISION_CONFLICT");
  assert.equal((await call("update_controls",{...absolute,baseRevision:1})).structuredContent.code,"REVISION_EXPIRED");
  // Exercise the native Restore drawing state button with a different data set.
  const replacement = structuredClone(snapshot);
  replacement.originalData.mainDataArr[0].fileData =
    replacement.originalData.mainDataArr[0].fileData.replace("12月10日", "Test day");
  await page.evaluate(drawing => {
    window.showOpenFilePicker = async () => [{getFile:async () =>
      new File([JSON.stringify(drawing)],"replacement.json",{type:"application/json"})}];
  },replacement);
  await handle.click();
  await page.locator(".plot-control-tab").getByText("data",{exact:true}).evaluate(el=>el.click());
  const restoreGroup = page.locator(".plot-control-group").filter({hasText:"Restore drawing state"});
  await restoreGroup.locator(".plot-control-row button").first().evaluate(el=>el.click());
  await page.locator("#svg").getByText("Test day",{exact:true}).waitFor();
  await handle.filter({hasText:"v16"}).waitFor();
  const replaced = await call("update_controls",{...absolute,baseRevision:last.revision});
  assert.equal(replaced.structuredContent.code,"REVISION_CONFLICT");
  assert.equal(replaced.structuredContent.revision,16);
  await handle.click();
  console.log("Manual data replacement blocked stale absolute styles");

  // Only the Agent chooses these dimensions. The editor stores CSS px and
  // renders a separate PNG regardless of the requested physical size.
  const dimensions = [
    set("canvas","Canvas scale","width",80,"mm"), set("canvas","Canvas scale","height",60,"mm"),
    set("canvas","Margin","left",9,"mm"), set("canvas","Margin","bottom",13,"mm")
  ];
  const sized = await run("draw_chart",{...chart,baseRevision:16,tables:[{role:"main",data:temperatures}],changes:dimensions});
  const png = Buffer.from(sized.content[0].data,"base64");
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1024,768]);
  const getPage = async result => {
    const page = JSON.parse((await run("get_controls",{limit:200})).content[0].text);
    assert.equal(page.revision,result.structuredContent.revision);
    return page.controls;
  };
  const dimensionsAndType = items => items.filter(({path:[tab,,field]}) =>
    tab==="canvas" || field==="font-size" || field==="stroke-width");
  const first = dimensionsAndType(await getPage(sized));
  for (const {path:[tab,group,field],value,unit} of first) {
    if (field==="font-size" || field==="stroke-width") {
      assert.equal(unit,"px");
      assert.equal(value,snapshot.figureData[tab][group][field].value);
    }
  }
  const styled = await run("update_controls",{baseRevision:sized.structuredContent.revision,changes:[
    set("bar","Pure color","fill","#288654"),set("export","Global font style","font-family","Arial")
  ]});
  assert.deepEqual(dimensionsAndType(await getPage(styled)),first);
  const explicit = await run("update_controls",{baseRevision:styled.structuredContent.revision,changes:[
    set("xAxis","Text style","font-size",6,"pt"),set("xAxis","Label","font-size",7,"pt"),
    set("yAxis","Tick","stroke-width",0.5,"pt"),set("bar","Bar style","stroke-width",0.75,"pt"),
    set("xAxis","Text style","rotate",45)
  ]});
  const exported = await run("save_json",{baseRevision:explicit.structuredContent.revision});
  const physical = JSON.parse(await readFile(exported.content[0].text,"utf8"));
  const {canvas,xAxis,yAxis,bar} = physical.figureData;
  const near = (actual,expected) => assert(Math.abs(actual-expected)<1e-8,actual+" vs "+expected);
  near(canvas["Canvas scale"].width.value,80*96/25.4);
  near(canvas["Canvas scale"].height.value,60*96/25.4);
  near(canvas.Margin.left.value,9*96/25.4);
  near(canvas.Margin.bottom.value,13*96/25.4);
  near(xAxis["Text style"]["font-size"].value,8);
  near(xAxis.Label["font-size"].value,7*96/72);
  near(yAxis.Tick["stroke-width"].value,0.5*96/72);
  near(bar["Bar style"]["stroke-width"].value,1);
  assert.equal(xAxis["Text style"].rotate.value,45);
  assert(!JSON.stringify(physical).includes("preferredUnit"));
  const loaded = await run("draw_chart",{...chart,baseRevision:explicit.structuredContent.revision,
    drawingFile:exported.content[0].text});
  assert.deepEqual(loaded.content,explicit.content);
  console.log("Physical sizes, default typography, local edits, PNG dimensions and JSON round trip passed");
  console.log("Ten consecutive edits using only returned metadata. Redraw, restore, Agent and expired history guarded");
  await disconnect.click();
  await drawer.getByRole("button",{name:"连接",exact:true}).waitFor();
  console.log("Ordinary visit has no discovery until drawer opens. Manual connect/disconnect passed");
  const launch = (await run("open_canvas",{chartType:"barPlot",target:"embedded"})).content[0].text;
  assert(launch.startsWith(url+"#chiplot="));
  await page.goto("about:blank");
  // Hold the data request so we can observe the pre-Vue workbench as well.
  let resume;
  dataGate = new Promise(resolve => { resume = resolve; });
  await page.goto(launch);
  await page.locator(".plot-workbench-stage").waitFor();
  assert.equal(page.url(),url);
  assert.equal(await page.locator("#control-container").count(),0);
  assert.equal(await page.locator(".plot-workbench-control-shell").isVisible(),false);
  assert.equal((await page.locator(".plot-workbench-stage").boundingBox()).width,1350);
  resume();
  await page.getByText("Codex · "+state.instance.name).or(handle.filter({hasText:state.instance.name})).first().waitFor();
  await assertPanel(false);
  assert.equal((await page.locator(".plot-workbench-stage").boundingBox()).width,1350);
  assert.equal(await page.evaluate(() => "takeChiPlotLaunch" in window),false);
  assert.equal(page.url(), url);
  assert.equal((await status()).connected,true);
  assert.equal(JSON.parse((await other.call("get_canvas")).content[0].text).connected,false);
  assert.equal((await status()).revision,0);
  assert.equal(await page.locator("iframe").count(),0);
  const draw = await run("draw_chart",{chartType:"barPlot",baseRevision:0,tables:[{role:"main",file:"example.xlsx"}],
    changes:[set("bar","Pure color","fill","#198754"),set("bar","Bar text","switch",true)]});
  assert.equal(draw.content[0].mimeType,"image/png");
  assert.equal(await page.locator("#svg .bar-rect-style").count(),3);
  await page.locator("#svg").getByText("Orange",{exact:true}).waitFor();
  await screenshot("connected");
  await assertPanel(false);
  const artboard = await page.locator("#svg-div").boundingBox();
  assert(Math.abs(artboard.x + artboard.width/2 - 675) < 2, "artboard should be centered");
  await toggle.click();
  await assertPanel(true);
  assert.equal((await status()).revision,1);
  console.log("Native page launched on the correct instance, cleaned URL, Excel → real SVG and PNG passed");
  await page.locator(".plot-control-tab").getByText("xAxis",{exact:true}).click();
  const rotate = page.locator('[id="xAxisText stylerotate"]');
  await rotate.fill("15");
  await rotate.press("Tab");
  await handle.filter({hasText:"v2"}).waitFor();
  assert.equal((await status()).revision,2);
  assert((await call("update_controls",{baseRevision:1,changes:[set("xAxis","Text style","rotate",45)]})).isError);
  const result = await run("update_controls",{baseRevision:draw.structuredContent.revision,onConflict:"retry_latest",changes:[set("bar","Pure color","fill","#d94d40")]});
  assert.equal(result.structuredContent.revision,3);
  await assertPanel(true);
  const data = JSON.parse(await readFile((await run("save_json",{baseRevision:3})).content[0].text));
  assert.equal(Number(data.figureData.xAxis["Text style"].rotate.value),15);
  assert.equal(data.figureData.bar["Pure color"].fill.value,"#d94d40");
  await handle.click();
  await screenshot("drawer");
  await drawer.locator(".version").last().click();
  await handle.filter({hasText:"v4"}).waitFor();
  await assertPanel(true);
  assert.equal(await rotate.inputValue(),"-45");
  const layoutCopy = await run("create_layout",{baseRevision:4});
  assert.match(layoutCopy.content[0].text,/figure_layout\.html/);
  assert.equal(layoutCopy.structuredContent.revision,4);
  assert.equal(layoutCopy.structuredContent.connectionId,draw.structuredContent.connectionId);
  await handle.click();
  // Issue the stale request without waiting for the 300 ms manual edit timer.
  if (!await rotate.isVisible()) await page.locator(".plot-control-tab").getByText("xAxis",{exact:true}).click();
  await rotate.fill("22");
  await rotate.press("Tab");
  const target = set("xAxis","Text style","rotate",35);
  const relative = await call("update_controls",{baseRevision:4,onConflict:"reject",changes:[target]});
  assert.equal(relative.structuredContent.code,"REVISION_CONFLICT");
  assert.equal(relative.structuredContent.revision,5);
  const invalid = await call("update_controls",{baseRevision:4,onConflict:"retry_latest",
    changes:[target,set("bar","Pure color","unknown",2)]});
  assert.equal(invalid.structuredContent.code,"VALIDATION_ERROR");
  assert.equal(invalid.structuredContent.revision,5);
  assert.equal(await rotate.inputValue(),"22");
  const override = await run("update_controls",{baseRevision:4,onConflict:"retry_latest",changes:[target]});
  assert.equal(override.structuredContent.revision,6);
  assert.equal(await rotate.inputValue(),"35");
  assert.equal((await call("update_controls",{baseRevision:4,onConflict:"retry_latest",changes:[target]}))
    .structuredContent.code,"REVISION_CONFLICT");
  const font = page.locator('[id="xAxisText stylefont-size"]');
  const readFont = async () => JSON.parse((await run("get_controls",{
    tab:"xAxis",group:"Text style",field:"font-size"
  })).content[0].text);
  const fontSize = value => ({...set("xAxis","Text style","font-size",value),unit:"pt"});
  if (!await font.isVisible()) await page.locator(".plot-control-tab").getByText("xAxis",{exact:true}).click();
  await font.fill("18");
  await font.press("Tab");
  const fixed = await run("update_controls",{baseRevision:6,onConflict:"retry_latest",changes:[fontSize(12)]});
  assert.equal(fixed.structuredContent.revision,8);
  assert.equal((await readFont()).controls[0].value,16);
  await font.fill("19");
  await font.press("Tab");
  const staleFont = await call("update_controls",{baseRevision:8,onConflict:"reject",changes:[fontSize(14)]});
  assert.equal(staleFont.structuredContent.code,"REVISION_CONFLICT");
  const latestFont = await readFont();
  const px = latestFont.controls[0].value;
  await run("update_controls",{connectionId:latestFont.connectionId,baseRevision:latestFont.revision,
    changes:[fontSize(px * 0.75 + 2)]});
  assert(Math.abs((await readFont()).controls[0].value - px - 2 / 0.75) < 0.001);
  console.log("Absolute 12pt and recalculated relative +2pt with no get_canvas passed");
  console.log("Pending manual edit flushed. Relative conflict, invalid batch rollback, absolute same-field override and replay guard passed");
  console.log("Manual native edits, stale guard, agent edit, JSON, drawer restore and layout passed");
  const download = async () => {
    const layout = await run("create_layout",{baseRevision:(await status()).revision});
    const id = new URL(layout.content[0].text).searchParams.get("figureProject");
    return page.evaluate(id => new Promise((resolve,reject) => {
      const db = indexedDB.open("chiplot-figure-layout");
      db.onerror = () => reject(db.error);
      db.onsuccess = () => {
        const request = db.result.transaction("projects").objectStore("projects").get(id);
        request.onsuccess = () => resolve(request.result.layers[0].snapshot.svg);
        request.onerror = () => reject(request.error);
        db.result.close();
      };
    }), id);
  };
  await checkControlTools({call,run,status,page,download,workspace,output});
  const latest = await status();
  assert.equal(latest.versions.length,12);
  const socketsBefore = sockets.length;
  await page.reload();
  await handle.filter({hasText:"v"+latest.revision}).waitFor();
  await assertPanel(true);
  assert.equal(await drawer.isVisible(),false);
  assert.equal((await status()).connected,false);
  assert.equal(sockets.length,socketsBefore);
  await handle.click();
  await drawer.locator("option[value='"+state.instance.id+"']").waitFor({state:"attached"});
  await drawer.locator("select").selectOption(state.instance.id);
  await drawer.getByRole("button",{name:"连接",exact:true}).click();
  await disconnect.waitFor();
  const reconnected = await status();
  assert.deepEqual(reconnected.versions,[latest.revision]);
  assert.notEqual(reconnected.connectionId,latest.connectionId);
  const old = await call("update_controls",{connectionId:latest.connectionId,baseRevision:latest.revision,
    onConflict:"retry_latest",changes:[set("bar","Pure color","fill","#0066CC")]});
  assert.equal(old.structuredContent.code,"CONNECTION_CHANGED");
  assert.equal((await run("get_preview")).content[0].mimeType,"image/png");
  console.log("Reload preserves the latest version, waits for consent and reconnects");
  await disconnect.click();
  await drawer.getByRole("button",{name:"连接",exact:true}).waitFor();
  await page.goto("about:blank");
  await page.goto(launch);
  await drawer.getByRole("alert").filter({hasText:"过期"}).waitFor();
  await assertPanel(false);
  await toggle.click();
  await assertPanel(true);
  assert.equal((await status()).connected,false);
  await page.goto("about:blank");
  await page.goto(url+"#chiplot=invalid");
  await handle.waitFor();
  await assertPanel(true);
  assert.equal(page.url(),url);
  console.log("Initial layout, auto-connect failure and user panel choices passed");
  const frame = await page.evaluateHandle(src => {
    const iframe = document.createElement("iframe");
    iframe.src = src;
    document.body.append(iframe);
    return iframe;
  },launch);
  const embedded = page.frameLocator("iframe");
  await embedded.locator("#control-container").waitFor({state:"attached"});
  assert.equal(await embedded.locator("#plot-workbench-control-toggle").getAttribute("aria-expanded"),"true");
  assert.equal(await embedded.locator(".agent-handle").count(),0);
  await frame.evaluate(el => el.remove());
  // Exercise only the synchronous bootstrap for links with special lifecycles.
  // Do not fetch linked data or require an actual Figure Layout project.
  const special = await context.newPage();
  await special.route("**/bar_plot.html?*", r=>r.fulfill({path:path.join(dist,"bar_plot.html")}));
  await special.route("**/*.js", r=>r.fulfill({contentType:"text/javascript",body:""}));
  for (const query of ["figureRender=1", "figureProject=test&figureLayer=1", "originalJsonDataUri=local"]) {
    await special.goto(url+"?"+query+new URL(launch).hash);
    assert.equal(special.url(),url+"?"+query);
    assert.equal(await special.locator(".plot-workbench-control-shell").isVisible(),true);
    assert.equal(await special.evaluate(() => "takeChiPlotLaunch" in window),false);
  }
  await special.close();
  console.log("Embedded editors and special drawing links keep their own initial layout");
  assert.deepEqual(errors,[]);
  console.log("Launch replay rejected. No unexpected network requests");
} catch (error) {
  console.error("Page diagnostics",errors.slice(0,5),await page.locator(".agent-dock").textContent({timeout:500}).catch(()=>""));
  await screenshot("failure");
  throw error;
} finally {
  await browser.close();
  await other.client.close();
  await client.close();
  await rm(dir,{recursive:true,force:true});
}
