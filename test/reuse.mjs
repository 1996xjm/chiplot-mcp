// Compile a second real editor with a test-only adapter. Do not register it for users.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../../../static/xiaochiPlot/vue3/node_modules/vite/dist/node/index.js";
import vue from "../../../static/xiaochiPlot/vue3/node_modules/@vitejs/plugin-vue/dist/index.mjs";
import { chromium } from "../../../static/xiaochiPlot/vue3/node_modules/playwright-core/index.mjs";
import { plotWorkbenchPlugin } from "../../../static/xiaochiPlot/vue3/vite-plugins/plotWorkbench.mjs";
import { charts } from "../charts.mjs";

const root = fileURLToPath(new URL("../../../static/xiaochiPlot/vue3/", import.meta.url));
const outDir = await mkdtemp(path.join(tmpdir(),"chiplot-second-"));
let browser;
try {
  await build({ root, configFile:false, logLevel:"error",
    resolve:{alias:{vue:"vue/dist/vue.esm-bundler.js"}},
    plugins:[plotWorkbenchPlugin(),vue(),{
      name:"test-pie-adapter",enforce:"pre",
      transform(source,id) {
        if(!id.endsWith("/pages/piePlot.ts")) return;
        return 'import {attachAgent} from "../agent/mountAgentDrawer";\n' +
          source.replace("void bootMainPlotPage(","const ready = bootMainPlotPage(") +
          '\nvoid attachAgent(ready, async () => ({}));';
      }
    }],
    build:{outDir,rollupOptions:{input:path.join(root,"piePlot.html")}}
  });
  browser = await chromium.launch({channel:"chrome",headless:true});
  const page = await browser.newPage({viewport:{width:1350,height:832}});
  const errors = [];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*", route=>{
    const url = new URL(route.request().url());
    if(url.origin==="https://chiplot.online") {
      if(url.pathname==="/static/xiaochiPlot/data/pie_plot_data.tsv")return route.fulfill({path:path.join(root,"../data/pie_plot_data.tsv")});
      if(url.pathname==="/piePlot.html" || /^\/assets\/[\w.-]+$/.test(url.pathname)) return route.fulfill({path:path.join(outDir,url.pathname)});
    }
    return route.fulfill({status:204});
  });
  page.setDefaultTimeout(8000);
  await page.goto("https://chiplot.online/piePlot.html");
  const handle = page.locator(".agent-handle");
  await handle.waitFor();
  const field = page.locator('[id="piePie styleinnerRadius"]');
  await page.locator(".plot-control-tab").getByText("pie",{exact:true}).click();
  for (const [index,value] of ["8","12"].entries()) {
    await field.fill(value);
    await field.press("Tab");
    await handle.filter({hasText:"v"+(index+1)}).waitFor();
  }
  await handle.click();
  await page.locator("#agent-panel .version").last().click();
  await handle.filter({hasText:"v3"}).waitFor();
  assert.equal(await field.inputValue(),"8");
  const state=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("chiplot.native.piePlot.v1")));
  assert.equal(state.drawing.plotType,"piePlot");
  assert.equal(state.revision,3);
  assert.equal(charts.some(chart=>chart.chartType==="piePlot"),false);
  assert.deepEqual(errors,[]);
  console.log("Pie workbench reused the same drawer, native edits, restore and isolated history. No production registration.");
} finally {
  await browser?.close();
  await rm(outDir,{recursive:true,force:true});
}
