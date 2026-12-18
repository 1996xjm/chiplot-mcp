// Compile isolated fixtures from the registered native page entry points.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../../../static/xiaochiPlot/vue3/node_modules/vite/dist/node/index.js";
import vue from "../../../static/xiaochiPlot/vue3/node_modules/@vitejs/plugin-vue/dist/index.mjs";
import { chromium } from "../../../static/xiaochiPlot/vue3/node_modules/playwright-core/index.mjs";
import { plotWorkbenchPlugin } from "../../../static/xiaochiPlot/vue3/vite-plugins/plotWorkbench.mjs";
import { chartSpec, charts } from "../charts.mjs";

const root = fileURLToPath(new URL("../../../static/xiaochiPlot/vue3/", import.meta.url));
const outDir = await mkdtemp(path.join(tmpdir(),"chiplot-layers-"));
assert.deepEqual(charts.map(c => c.chartType),["barPlot","networkPlot"]);
assert.equal(chartSpec("networkPlot").layers,undefined);
const fixture = `
import { compareRows, alignByKey } from "../agent/data/comparison";
import { references } from "../agent/input/relations";
import { tableRows } from "../agent/layers/sources";
import { createLayerRuntime } from "../agent/layers/runtime";
import { xyColorBlock } from "../agent/layers/adapters/xyColorBlock";
import { nativeControls,editNativeControls } from "../agent/layers/controls";
import category from "../../../../../tools/chiplot-mcp/contracts/layers/categoryColorBlock.json";
function bind(type,target,native) {
  return {type,target,key:[target,"id"],nativeTypes:{default:native},multiple:true,followOrientation:false};
}
const networkAdapter = {
  controls: item => nativeControls(item.stat),
  edit(item,style) { editNativeControls(item,style,nativeControls(item.stat)); }
};
const spec = (type,valueType) => ({...category,type,adapter:"network",input:{valueColumns:{min:1,max:1,type:valueType}}});
ready.then(async plot => {
  const matrix = plot.plotType === "heatmap";
  const transposed = () => !!plot.figureData.cell?.["Cell style"]["Transpose X/Y"].value;
  const orientation = () => transposed() ? "transposed" : "default";
  const data = table => table.map(row=>row[table.columns[0]]);
  const runtime = createLayerRuntime(plot,matrix ? {
    orientation, specs:[category], adapters:{xyColorBlock},
    bindings:[bind(category.type,"row","color block of yAxis"),bind(category.type,"column","color block of xAxis")],
    domain:b=>b.target==="row" ? data(plot.original_data) : plot.original_data.columns.slice(1),
    axis:b=>(b.target==="row")===transposed() ? "x" : "y"
  } : {
    orientation, specs:[spec("nodeColor","category"),spec("linkWidth","number")],
    adapters:{network:networkAdapter},bindings:[bind("nodeColor","nodes","color categories of nodes"),
      bind("linkWidth","edges","thickness of links")],
    domain:b=>data(b.target==="nodes" ? plot.nodesData : plot.linksData)
  });
  window.testLayers={plot,runtime,orientation,compareRows,alignByKey,references,tableRows};
});
`;
const sample = new Map([
  ["heatmap_data.tsv","ID\tC1\tC2\tC3\nR1\t4\t8\t1\nR2\t5\t3\t6"],
  ["unweight.glasso_node.tsv","id\tname\nA\tApple\nB\tBee\nC\tCherry"],
  ["unweight.glasso_edge.tsv","id\tsource\ttarget\nE1\tA\tB\nE2\tA\tC"]
]);
let browser;
try {
  await build({root,configFile:false,logLevel:"error",resolve:{alias:{vue:"vue/dist/vue.esm-bundler.js"}},
    plugins:[plotWorkbenchPlugin(),vue(),{
      name:"test-only-native-layer-adapters",enforce:"pre",
      transform(source,id) {
        if(id.endsWith("/pages/heatmap.ts")) return source.replace("void bootMainPlotPage(","const ready = bootMainPlotPage(")+fixture;
        if(id.endsWith("/pages/networkPlot.ts")) return source.split("void attachAgent(")[0]+fixture;
      }
    }], build:{outDir,rollupOptions:{input:["heatmap.html","network_plot.html"].map(p=>path.join(root,p))}}});
  browser=await chromium.launch({channel:"chrome",headless:true});
  const page=await browser.newPage({viewport:{width:1350,height:832}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
    const req=route.request(), url=new URL(req.url());
    if(req.method()==="GET" && !url.search) {
      if(url.origin==="https://chiplot.online"){
        if(sample.has(path.basename(url.pathname))) return route.fulfill({body:sample.get(path.basename(url.pathname)),contentType:"text/plain"});
        if(["/heatmap.html","/network_plot.html"].includes(url.pathname) || /^\/assets\/[\w.-]+$/.test(url.pathname))
          return route.fulfill({path:path.join(outDir,url.pathname)});
      }
      if(/\.(ico|png|css|jpg|svg|gif)$/.test(url.pathname)) return route.fulfill({status:204});
    }
    errors.push(req.method()+" "+url.pathname);
    return route.abort();
  });
  page.setDefaultTimeout(8000);
  for(const name of ["heatmap","network_plot"]) {
    await page.goto("https://chiplot.online/"+name+".html");
    await page.waitForFunction(()=>window.testLayers);
    const result=await page.evaluate(async () => {
      const {plot,runtime,orientation,compareRows,alignByKey,references,tableRows}=window.testLayers;
      const list=()=>runtime.inspect({action:"list"},true,[]).layers;
      const table=(name,rows)=>({role:"layer",name,header:["id","value"],rows,numbers:rows.map((_,i)=>i+2)});
      const add=(type,target,changes=[])=>({op:"add",type,target,changes,source:{table:target,key:"id",columns:["value"]}});
      const edit=async (operations,rows=[])=>{
        runtime.stage({operations,rows},orientation()).install();
        runtime.resetIds();
        await plot.settleLayoutExport?.(true);
        return list();
      };
      const change=(tab,group,field,value)=>({path:[tab,group,field],value});
      if(plot.plotType==="heatmap"){
        const layers=await edit([add("categoryColorBlock","row"),add("categoryColorBlock","column")],[
          table("row",[["R2","Y"],["R1","X"]]),table("column",[["C1","A"],["C2","A"],["C3","B"]])]);
        const rects=()=>Array.from(document.querySelectorAll('#svg rect[class^="color-block-rect-"]'),r=>[
          r.__data__.name, Number(r.getAttribute("width"))>Number(r.getAttribute("height"))]);
        // Measure in plot units so a band inside the matrix cannot pass
        // simply because it has the right shape or group names.
        function outsideMatrix() {
          const toMain=plot.maingroup.node().getCTM().inverse();
          return Array.from(document.querySelectorAll('#svg rect[class^="color-block-rect-"]')).every(rect=>{
            const box=rect.getBBox();
            const m=toMain.multiply(rect.getCTM());
            const start=new DOMPoint(box.x,box.y).matrixTransform(m);
            const end=new DOMPoint(box.x+box.width,box.y+box.height).matrixTransform(m);
            return box.width>box.height ? end.y<0 || start.y>plot.innerHeight : end.x<0 || start.x>plot.innerwidth;
          });
        }
        const before=rects(), outside=[outsideMatrix()];
        const from=orientation();
        plot.figureData.cell["Cell style"]["Transpose X/Y"].value=true;
        plot.init();
        runtime.stage(undefined,from).install();
        const after=rects();
        outside.push(outsideMatrix());
        const axes=list().map(l=>l.axis);
        await edit([{op:"hide",layerId:list()[0].layerId}]);
        const hidden=rects().length;
        const annotations={...table("shared",[["R2","A","I"],["R1","B","J"]]),header:["id","value","second"]};
        const first={...add("categoryColorBlock","row"),source:{table:"shared",key:"id",columns:["value"]}};
        const second={...first,source:{...first.source,columns:["second"]}};
        const reordered={...annotations,rows:[...annotations.rows].reverse()};
        const diff=compareRows(annotations,reordered,["id","second"]);
        const next=await edit([first,second],[reordered]);
        const d=plot.layerStateCore.state;
        const pair=d.layerList.slice(-2);
        const shared=pair[0].layerDataFlieKey===pair[1].layerDataFlieKey &&
          pair[0].layerDataColumns[0]!==pair[1].layerDataColumns[0];
        const rebuilt=pair.map(l=>d.layerStatistic[l.layerType][l.layerStatisticIndex].categoryList.map(String).sort());
        return {axes,before,after,outside,targets:layers.map(l=>l.target),hidden,shared,rebuilt,diff};
      }
      const colors=[change("symbol","symbol color","switch",true),change("symbol","symbol color","Cold","#1688aa"),change("symbol","symbol color","Warm","#ef7335")];
      const layers=await edit([add("nodeColor","nodes",colors),add("linkWidth","edges",[
        change("link","Thickness","min-value",2),change("link","Thickness","max-value",7)])],
        [table("nodes",[["C","Cold"],["A","Cold"],["B","Warm"]]),table("edges",[["E2","9.00"],["E1","2.0"]])]);
      const nodes=Array.from(document.querySelectorAll('#svg g[fill="currentColor"] > g > path'),p=>p.getAttribute("fill"));
      const widths=()=>Array.from(document.querySelectorAll('#svg g[fill="none"] > path'),p=>Number(p.getAttribute("stroke-width")));
      const before=widths();
      let invalid;
      try { runtime.inspect({action:"validate",operations:[add("linkWidth","edges")]},true,[table("edges",[["A","2"]])]); }
      catch(e){invalid=e.code;}
      const [remaining]=await edit([{op:"delete",layerId:layers[0].layerId},
        {op:"update",layerId:layers[1].layerId,changes:[change("link","Thickness","max-value",5)]}]);
      const old=tableRows(plot.nodesData,"nodes"),next={...old,rows:[...old.rows].reverse()};
      old.role="nodes";
      // D3 forceLink replaces the endpoint strings with live node objects.
      const key=plot.nodesData.columns[0];
      const endpoints=plot.linksData.map(e=>({...e,source:e.source[key],target:e.target[key]}));
      const edges=tableRows(Object.assign(endpoints,{columns:plot.linksData.columns}),"edges");
      edges.role="edges";
      const params={relations:["source","target"].map(k=>({type:"foreignKey",from:["edges",k],to:["nodes","id"]}))};
      const verified=references([old,edges],params);
      const removed=references([{...old,rows:old.rows.slice(1)},edges],params);
      const layout={};
      plot.captureLayoutState(layout);
      const aligned=alignByKey(old,next,["id"],layout.layoutNodePositions,()=>null);
      const back=alignByKey(next,old,["id"],aligned,()=>null);
      plot.restoreLayoutState({layoutNodePositions:back});
      const restored={}; plot.captureLayoutState(restored);
      return {nodes,before,after:widths(),remaining:remaining.target,invalid,verified:verified.missing,
        missing:removed.missing,layout:JSON.stringify(layout)===JSON.stringify(restored) &&
          JSON.stringify(aligned[0])===JSON.stringify(layout.layoutNodePositions.at(-1)),diff:compareRows(old,next)};
    });
    if(name==="heatmap"){
      assert.deepEqual(result.targets,["row","column"]);
      assert.deepEqual(result.axes,["x","y"]);
      assert.deepEqual(Object.fromEntries(result.before),{A:true,B:true,X:false,Y:false});
      assert.deepEqual(Object.fromEntries(result.after),{A:false,B:false,X:true,Y:true});
      assert.equal(result.hidden,2);
      assert(result.shared && result.diff.reordered && !result.diff.modifiedRows);
      assert.deepEqual(result.rebuilt,[["A","B"],["I","J"]]);
      assert.deepEqual(result.outside,[true,true]);
    } else {
      assert.deepEqual(result.nodes,["#1688aa","#ef7335","#1688aa"]);
      assert.deepEqual(result.before,[2,7]);
      assert.deepEqual(result.after,[2,5]);
      assert.equal(result.remaining,"edges");
      assert.equal(result.invalid,"LAYER_RELATION_ERROR");
      assert(result.layout && result.diff.reordered && !result.diff.modifiedRows);
      assert.equal(result.verified,0);
      assert.equal(result.missing,2);
    }
    assert.deepEqual(errors,[]);
    console.log("Native",name,"layer reuse passed");
  }
} finally {
  await browser?.close();
  await rm(outDir,{recursive:true,force:true});
}
