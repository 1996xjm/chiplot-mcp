// End-to-end test of the built website with a real stdio MCP process.
// All HTTP requests are intercepted. No production traffic or user files.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startClient } from "./client.mjs";
import { set } from "./controls.mjs";

const site = fileURLToPath(new URL("../../../static/xiaochiPlot/vue3/", import.meta.url));
const dist = process.env.CHIPLOT_TEST_DIST || path.resolve(site, "../vue3_dist");
const require = createRequire(path.join(site, "package.json"));
const { chromium } = require("playwright-core");
const xlsx = require("xlsx");
// The default runs a simulated HTTPS site, with no network access. The
// --preview variant serves these same assets with the real Vite preview router.
const loopback = process.argv.includes("--preview");
const base = "/static/xiaochiPlot/vue3_dist/";
const vite = loopback ? await import(pathToFileURL(path.join(site,"node_modules/vite/dist/node/index.js"))) : null;
const localSite = await vite?.preview({ root:site, build:{outDir:dist}, preview:{host:"127.0.0.1", port:0} });
const origin = localSite ? "http://127.0.0.1:" + localSite.httpServer.address().port : "https://chiplot.online";
const directory = await mkdtemp(path.join(tmpdir(), "chiplot-canvas-"));
const output = process.env.CHIPLOT_TEST_OUTPUT;
if (output) await mkdir(output, { recursive: true });
const workspace = file => path.join(directory, file);
const data = [["Label","Score"], ["Plum",23], ["Orange",32], ["Apple",18]];
const workbook = xlsx.utils.book_new();
xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet(data), "bars");
xlsx.writeFile(workbook, workspace("example.xlsx"));
xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet([
  ["ignore", "reading", "sample"], ["not used", 3, "Red"], ["not used", 7, "Blue"]
]), "other");
xlsx.writeFile(workbook, workspace("two.xlsx"));
const wideBook=xlsx.utils.book_new();
const long=Array.from({length:60},(_,i)=>"测".repeat(90)+i);
for(const [name,values] of [["wide",[long]],["empty",[]],["hidden",[["private"]]],...Array.from({length:10},(_,i)=>["tab"+i,data])])
  xlsx.utils.book_append_sheet(wideBook,xlsx.utils.aoa_to_sheet(values),name);
xlsx.utils.book_set_sheet_visibility(wideBook,2,1);
xlsx.writeFile(wideBook,workspace("wide.xlsx"));
await writeFile(workspace("oops.csv"), "Label,Score\nA,1\nA,2");
await writeFile(workspace("missing.tsv"), "Label\tScore\nA\t1\nB\tNA");
const repeated = "Label,Score\nA,3\nA,5\nB,NA\nC,0\nA,7";
await writeFile(workspace("repeated.csv"), repeated);
await writeFile(workspace("bad-number.csv"), "Label,Score\nA,10\nB,10 mg");
await writeFile(workspace("input.json"), '{"plotType":"heatmap"}');

let browser, client, call;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: { width: 1350, height: 832 }, acceptDownloads: true, serviceWorkers: "block"
  });
  const page = await context.newPage();

  const errors = []
  const drawer = page.locator('#agent-panel')
  const status = async () => JSON.parse((await run('get_canvas')).content[0].text)
  const run = async (name, args) => {
    const result = await call(name,args)
    assert(!result.isError, name+' '+result.structuredContent?.code)
    return result
  }
  const native = origin + '/bar_plot.html'
  const cdp = await context.newCDPSession(page)
  const {targetInfo} = await cdp.send('Target.getTargetInfo')
  const permission = setting => cdp.send('Browser.setPermission', {
    permission:{name:'loopback-network'},setting,origin,browserContextId:targetInfo.browserContextId
  })
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url())
    if(request.method()==='GET'){
      if(url.origin===origin){
        if(loopback)return route.continue()
        if(url.href===native)return route.fulfill({path:path.join(dist,'bar_plot.html')})
        if(url.pathname.startsWith(base+'assets/'))return route.fulfill({path:path.join(dist,'assets',path.basename(url.pathname))})
        if(url.pathname==='/static/xiaochiPlot/data/bar_plot_data.tsv')
          return route.fulfill({path:path.join(site,'../data/bar_plot_data.tsv')})
        if(/^\/static\/icon\/(hand|index|bilibili|gzh)\.png$/.test(url.pathname))
          return route.fulfill({status:204})
        if(url.pathname.endsWith('.ico'))return route.fulfill({status:204})
      }
      if(url.hostname==='1996xjm.github.io' && url.pathname.endsWith('.css'))
        return route.fulfill({contentType:'text/css',body:''})
    }
    errors.push(request.method()+' '+url.pathname)
    return route.abort()
  })
  page.on('pageerror',error=>errors.push(error.message))
  page.setDefaultTimeout(10000)
  if(!loopback)await permission('denied')
  await page.goto(native)
  await page.locator('#svg .bar-rect-style').first().waitFor()
  await page.locator('.agent-handle').click()
  if(!loopback){
    await drawer.getByRole('alert').waitFor()
    assert(await page.locator('#svg .bar-rect-style').count()>0)
    await permission('granted')
    await drawer.getByText('重新检测',{exact:true}).click()
  }
  // Open the native drawer before starting the local process.
  ;({client,call}=await startClient(directory,origin))
  const id=(await status()).instance.id
  const item='option[value="'+id+'"]'
  await drawer.locator(item).waitFor({state:'attached'})
  assert.equal((await status()).connected,false)
  await drawer.locator('select').selectOption(id)
  await drawer.getByRole('button',{name:'连接',exact:true}).click()
  await drawer.getByText('断开连接',{exact:true}).waitFor()
  assert.equal((await status()).chartType,'barPlot')
  const duplicate=await context.newPage()
  await duplicate.goto(native)
  await duplicate.locator('.agent-handle').click()
  await duplicate.locator('#agent-panel '+item+':disabled').waitFor({state:'attached',timeout:8000})
  await duplicate.close()
  await page.bringToFront()
  console.log('Native page-first discovery, explicit consent and occupied tab passed')
    const sheets = JSON.parse((await run("inspect_table",{file:"two.xlsx"})).content[0].text);
    assert.deepEqual(sheets.sheets.map(s=>s.name),["bars","other"]);
    assert.deepEqual(sheets.sheets[0].columns,data[0]);
    assert.equal(sheets.total,2);
    const schema = JSON.parse((await run("inspect_table",{file:"two.xlsx",sheet:"other"})).content[0].text);
    assert.deepEqual(schema,{total:1,sheets:[{name:"other",columns:["ignore","reading","sample"],rows:2}]});
    const single=await run("inspect_table",{file:"two.xlsx",sheet:"other",limit:1});
    assert.deepEqual(JSON.parse(single.content[0].text),schema);
    assert((await call("inspect_table",{file:"two.xlsx",sheet:"other",offset:1})).isError);
    const inspect=async opts=>JSON.parse((await run("inspect_table",{file:"wide.xlsx",...opts})).content[0].text);
    const wide=await inspect({});
    assert.equal(wide.total,12);
    assert.deepEqual(wide.sheets[1],{name:"empty",status:"empty"});
    assert.equal(wide.nextOffset,8);
    assert(!JSON.stringify(wide).includes("hidden"));
    assert.equal((await inspect({sheet:"hidden"})).sheets[0].columns[0],"private");
    assert.equal((await inspect({offset:8})).sheets.length,4);
    const big=await inspect({sheet:"wide",columnLimit:50});
    assert(Buffer.byteLength(JSON.stringify(big))<=4096);
    const next=big.sheets[0].nextColumnOffset;
    assert(next>0 && next<50);
    assert.equal((await inspect({sheet:"wide",columnOffset:next})).sheets[0].columns[0],long[next]);
    assert((await call("inspect_table",{file:"wide.xlsx",columnOffset:2})).isError);
    assert.equal((await status()).revision,0);

  const draw = (baseRevision,table) => run('draw_chart',{chartType:'barPlot',baseRevision,tables:[{role:'main',...table}]})
  const first=await draw(0,{file:'example.xlsx'})
  assert.equal(first.content[0].mimeType,'image/png')
  assert.equal(await page.locator('#svg .bar-rect-style').count(),3)
  const savedData=async baseRevision=>{
    const result=await run('save_json',{baseRevision})
    return JSON.parse(await readFile(result.content[0].text,'utf8')).originalData.mainDataArr[0].fileData
  }
  assert.equal(await savedData(1),data.map(row=>row.join('\t')).join('\n'))
  const prepare={duplicates:'mean',missing:'drop'}
  for(const table of [{file:'oops.csv'},{file:'missing.tsv'},{file:'bad-number.csv',prepare},
    {file:'repeated.csv',prepare:{duplicates:'mean'}},{file:'repeated.csv',prepare:{missing:'drop'}}]){
    assert((await call('draw_chart',{chartType:'barPlot',tables:[{role:'main',...table}],baseRevision:1})).isError)
    assert.equal((await status()).revision,1)
  }
  const mean=await draw(1,{file:'repeated.csv',prepare})
  assert.deepEqual(mean.structuredContent.summary,{rows:5,dropped:1,bars:2,duplicates:'mean'})
  assert.equal(await savedData(2),'Label\tScore\nA\t5\nC\t0')
  const share=drawer.locator('input[type=checkbox]')
  await share.uncheck()
  assert((await call('inspect_table',{file:'two.xlsx'})).isError)
  const sum=await draw(2,{file:'repeated.csv',prepare:{...prepare,duplicates:'sum'}})
  assert.equal(sum.structuredContent.preview,'canvas only')
  assert.equal(sum.structuredContent.summary,undefined)
  assert.equal(await savedData(3),'Label\tScore\nA\t15\nC\t0')
  assert.equal(await readFile(workspace('repeated.csv'),'utf8'),repeated)
  await share.check()
  for(let i=3;i<14;i++){
    const edit=await run('update_controls',{baseRevision:i,changes:[set('title','Title text','text','Round '+i)]})
    assert.equal(edit.structuredContent.revision,i+1)
    assert.equal(await drawer.locator('.version img').first().getAttribute('src'),'data:image/png;base64,'+edit.content[0].data)
  }
  assert.deepEqual((await status()).versions,[3,4,5,6,7,8,9,10,11,12,13,14])
  assert((await call('restore_revision',{baseRevision:14,revision:2})).isError)
  await run('restore_revision',{baseRevision:14,revision:3})
  assert.equal(await savedData(15),'Label\tScore\nA\t15\nC\t0')
  assert.equal(await drawer.locator('.version').count(),12)
  if(output)await page.screenshot({path:path.join(output,'native-drawer.png')})
  await drawer.getByText('断开连接',{exact:true}).click()
  await drawer.getByText('连接',{exact:true}).waitFor()
  assert((await call('get_preview')).isError)
  assert.deepEqual(errors,[])
  console.log('Native workbook paging, preparation, privacy, rolling history and disconnect passed')
} finally {
  await browser?.close()
  await client?.close()
  await localSite?.close()
  await rm(directory,{recursive:true,force:true})
}
