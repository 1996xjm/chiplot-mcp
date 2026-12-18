import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const set = (tab, group, field, value, unit) => ({path: [tab, group, field], value, unit});
const horizontalLabels = [
  set("xAxis", "Text style", "rotate", 0),
  set("xAxis", "Text style", "text-anchor", "middle")
];

function nativeLeaves(figure) {
  const result = new Map();
  for (const [tab, groups] of Object.entries(figure)) {
    for (const [group, fields] of Object.entries(groups)) {
      for (const [field, control] of Object.entries(fields)) {
        if (!control.type || ["file", "button"].includes(control.type)) continue;
        const index = control.optionValues ? control.optionValues.indexOf(control.value) : control.value;
        const value = control.type === "opt" ? control.optionList[index] : control.value;
        result.set(JSON.stringify([tab, group, field]), value);
      }
    }
  }
  return result;
}

// Change every discovered field to something *different* from its value,
// including hidden preferences and controls with non-index option storage.
function alternative({path:[,group,field],type,value,options}) {
  if (type === "boolean") return !value;
  if (type === "option") return options.find(name => name !== value && name !== "auto");
  if (type === "color") return "#356367";
  if (type === "palette") return ["#350036","#333333"];
  if (type === "weights") return [1,1,2];
  if (type === "intervals") return [[11,15]];
  if (type === "text") {
    if (field === "tickFormat" || field === "value-format") return ".2f";
    if (field === "tickValues") return "1,10,20,40";
    return "Changed";
  }
  assert.equal(type,"number");
  if (group === "Axis break") return {start:3,end:7,gap:8}[field];
  if (field === "min-value") return 1;
  if (field === "max-value") return 40;
  if (field.endsWith("opacity") || field === "padding") return 0.65;
  return value+1;
}

export async function checkControlTools({call, run, status, page, download, workspace, output}) {
  const get = async (name, args) => JSON.parse((await run(name, args)).content[0].text);
  const controls = args => get("get_controls", {detail:"full",...args});
  let revision = (await status()).revision;
  const drawing = async () => {
    const file = (await run("save_json",{baseRevision:revision})).content[0].text;
    return JSON.parse(await readFile(file,"utf8"));
  };
  const before = await drawing();
  async function commit(changes, file) {
    const start = performance.now();
    const result = file
      ? await run("draw_chart", { chartType:"barPlot", tables:[{role:"main",file}], baseRevision:revision, changes })
      : await run("update_controls", { baseRevision:revision, changes });
    assert.equal(result.structuredContent.revision, ++revision);
    assert.equal(result.content[0].mimeType, "image/png");
    assert.equal(await page.locator(".version img").first().getAttribute("src"),"data:image/png;base64," + result.content[0].data);
    return { ms: Math.round(performance.now()-start), image: Buffer.from(result.content[0].data,"base64") };
  }

  const spec = await get("describe_chart",{detail:"full"});
  assert.equal(spec.source,"current");
  assert.equal(spec.input.dataExample.length,1);
  assert.equal(spec.input.dataExample[0].role,"main");
  assert(spec.input.dataExample[0].data.length > 1);
  const full = await controls({limit:200});
  assert.equal(full.revision,spec.revision);
  assert.equal(full.connectionId,spec.connectionId);
  assert.equal(full.total,spec.total);
  assert.equal(full.controls.length,Math.min(spec.total,200));
  assert.equal(full.nextOffset,spec.total > 200 ? 200 : undefined);
  console.log("One describe_chart and one get_controls returned the contract, groups and %d of %d controls",full.controls.length,spec.total);
  const base = nativeLeaves(before.figureData);
  base.set(JSON.stringify(["bar","Color set","color"]),before.styleData.currentColorList);
  assert.equal(spec.total, base.size);
  assert.equal(spec.groups.reduce((n, group) => n + group.count,0),base.size);
  const all = [];
  let offset = 0;
  do {
    const chunk = await controls({ offset,limit:39 });
    assert.equal(chunk.revision,revision);
    assert.equal(chunk.total,base.size);
    all.push(...chunk.controls);
    offset = chunk.nextOffset;
  } while (offset !== undefined);
  assert.equal(all.length, base.size);
  assert.deepEqual(new Map(all.map(item=>[JSON.stringify(item.path),item.value])),base);
  const first = await controls({});
  assert.deepEqual(first.controls, all.slice(0,60));
  assert.equal(first.nextOffset, all.length > 60 ? 60 : undefined);
  assert.deepEqual(full.controls, all.slice(0,200));
  for (const item of all) {
    const [tab,group,field] = item.path;
    if (item.unit !== "px") assert(!("preferredUnit" in item),item.path.join("/"));
    if (field === "font-size" || field === "stroke-width") {
      assert.equal(item.unit,"px");
      assert.equal(item.preferredUnit,"pt");
    }
    if (tab === "canvas" && ["Canvas scale","Margin"].includes(group) && item.type === "number") {
      assert.equal(item.unit,"px");
      assert.equal(item.preferredUnit,"mm");
    }
  }
  assert.equal((await controls({search:"RoTaTe"})).total,2);
  assert.equal((await controls({search:"旋转"})).total,2);
  assert.deepEqual((await controls({tab:"title",group:"Background",field:"fill"})).controls[0].enabledBy,
    [["title","Background","switch"],["title","Title","switch"]]);
  assert.equal((await controls({tab:"xAxis",field:"text-anchor"})).controls[0].value,"end");
  assert.equal((await controls({group:"Text style",search:"字体大小"})).total,2);
  assert.equal((await controls({group:"Bar style", field:"padding"})).controls[0].max,1);
  assert.equal((await controls({tab:"data"})).total,0);
  assert.equal((await status()).revision,revision);
  console.log("Matched all",base.size,"native control paths and values including the palette");

  const horizontal = await commit(horizontalLabels);
  const edited = await drawing();
  const expected = structuredClone(before.figureData);
  expected.xAxis["Text style"].rotate.value = 0;
  expected.xAxis["Text style"]["text-anchor"].value = 1;
  assert.deepEqual(edited.figureData,expected);
  assert.deepEqual(edited.originalData,before.originalData);
  assert.deepEqual(edited.styleData,before.styleData);
  const svg = String(await download("SVG"));
  const ticks = await page.evaluate(source => {
    const doc = new DOMParser().parseFromString(source, "image/svg+xml");
    return [...doc.querySelectorAll("text")].filter(node => ["Plum","Orange","Apple"].includes(node.textContent))
      .map(node => [node.getAttribute("text-anchor"), node.getAttribute("transform")]);
  }, svg);
  assert.deepEqual(ticks,Array(3).fill(["middle","rotate(0)"]));
  if (output) await writeFile(path.join(output,"labels.png"),horizontal.image);
  console.log("Horizontal labels in one update_controls call:",horizontal.ms,"ms");

  const previous = (await status()).versions;
  for (const invalid of [
    set("xAxis", "Text style", "rotate", "45"),
    set("xAxis", "Text style", "text-anchor", "other"),
    set("xAxis", "Text style", "id", "text"),
    set("__proto__", "Text style", "rotate", 1),
    set("bar", "Bar style", "constructor", true),
    set("bar", "Bar style", "stroke-opacity", 1.1),
    set("bar", "Bar text", "value-format", "90000000f"),
    set("bar", "Pure color", "fill", "url(https://invalid.test)"),
    set("bar", "Bar color", "Unknown", "#ffffff"),
    set("bar", "Color set", "color", []),
    set("export", "Save figure", "save", true),
    set("canvas", "Zooming", "reset", true),
    set("canvas", "Margin", "left", 900),
    set("data", "data file", "select-file", "/tmp/test"),
    set("yAxis", "Axis break", "switch", true),
    set("yAxis", "Tick", "tickFormat", "bad format"),
    set("yAxis", "Tick", "min-value", 99),
    set("yAxis", "Tick", "tickValues", "1,NaN"),
    set("xAxis", "Tick", "tickValues", "0,1"),
    set("xAxis", "Text style", "rotate", 2, "mm"),
    set("xAxis", "Grid", "switch", "false"),
    horizontalLabels[0]
  ]) {
    const result = await call("update_controls", {baseRevision:revision, changes:[{...horizontalLabels[0],value:55},invalid]});
    assert(result.isError,JSON.stringify(invalid));
  }
  assert((await call("update_controls",{baseRevision:revision-1,changes:horizontalLabels})).isError);
  assert((await call("update_controls",{baseRevision:revision,changes:[]})).isError);
  assert.deepEqual((await status()).versions,previous);
  assert.deepEqual(await drawing(),edited);
  assert.equal((await run("get_preview")).content[0].data,horizontal.image.toString("base64"));
  console.log("Rejected invalid, unsafe, duplicate and stale edits without altering history or PNG");

  // Send every native value through the public API, including controls that
  // are inactive until switched on. No object keys or metadata are writable.
  const every = (await controls({limit:200})).controls.map(({path,value,mode}) => ({path,value:mode==="auto" ? "auto" : value}));
  await commit(every);
  assert.deepEqual((await drawing()).figureData, edited.figureData);
  const checkpoint = revision;
  const different = (await controls({limit:200})).controls.map(item => {
    const value = alternative(item);
    assert.notDeepEqual(value,item.value);
    return {path:item.path,value};
  });
  // The native renderer resets manual tick values and formats on the
  // category axis. Test each of those fields with its own axis numeric.
  const needsHorizontal = ({path:[tab,group,key]}) => group === "Orientation" ||
    (tab === "xAxis" && group === "Tick" && ["tickValues","tickFormat"].includes(key));
  for (const mode of [false,true]) {
    const batch = different.filter(item=>needsHorizontal(item) === mode);
    await commit(batch);
    const changed = await drawing();
    const actual = nativeLeaves(changed.figureData);
    actual.set(JSON.stringify(["bar","Color set","color"]),changed.styleData.currentColorList);
    const readback = new Map((await controls({limit:200})).controls.map(item=>[JSON.stringify(item.path),item.value]));
    assert.deepEqual(actual,readback);
    for(const change of batch) assert.deepEqual(actual.get(JSON.stringify(change.path)),change.value,change.path.join("/"));
    assert.deepEqual(changed.originalData,before.originalData);
  }
  await run("restore_revision",{baseRevision:revision,revision:checkpoint});
  revision++;
  console.log("Explicit value changes verified for",different.length,"of",base.size,"controls");
  const palette = ["#202040", "#795ca8", "#9bca91"];
  const advanced = await commit([
    set("canvas","Canvas scale","unit","px"), set("canvas","Canvas scale","width",127,"mm"),
    set("canvas","Margin","right",34), set("canvas","Margin","bottom",40),
    set("bar","Color set","color",palette),
    set("bar","Bar style","rx",4), set("bar","Bar style","ry",4),
    set("bar","Bar style","stroke-width",1.5,"pt"), set("bar","Bar style","stroke","#102050"),
    set("bar","Pattern type","pattern","hlines"), set("bar","Pattern style","spacing",5),
    set("bar","Bar text","font-size",10,"pt"), set("bar","Bar text","value-format",".1f"),
    set("yAxis","Tick","min-value",0), set("yAxis","Tick","max-value",40),
    set("yAxis","Tick","tickValues","0,10,20,30,40"), set("yAxis","Tick","tickFormat",".1f"),
    set("yAxis","Grid","stroke","#663300"), set("yAxis","Grid","switch",true),
    set("yAxis","Axis break","switch",true), set("yAxis","Axis break","gap",7),
    set("yAxis","Axis break","start",3), set("yAxis","Axis break","end",7),
    set("yAxis","Axis break","intervals",[[11,15]]), set("yAxis","Axis break","weights",[1,1,4]),
    set("right title","Title","switch",true), set("right title","Title text","text","Side"),
    set("background","Background","switch",true), set("background","Background","fill","#f8f7fe"),
    set("export","Save figure","format","pdf"), set("export","Save figure","fileName","fruit"),
    set("export","Global font style","font-family","Times New Roman")
  ]);
  const complex = await drawing();
  const graph = complex.figureData;
  assert.equal(graph.canvas["Canvas scale"].unit.value,"px");
  assert(Math.abs(graph.canvas["Canvas scale"].width.value-480)<1e-8);
  assert.equal(graph.bar["Bar style"]["stroke-width"].value,2);
  assert.deepEqual(graph.yAxis["Axis break"].intervals.value,[[11,15]]);
  assert.deepEqual(complex.styleData.currentColorList,palette);
  assert.deepEqual(complex.originalData,before.originalData);
  const vector = String(await download("SVG"));
  if (output) await writeFile(path.join(output,"advanced.svg"),vector);
  for(const token of ["rgb(32, 32, 64)","rgb(121, 92, 168)","rgb(155, 202, 145)",
    "Side","23.0","32.0","Times New Roman","rx=\"4\"","url(#pattern-hlines)","clipPath"]) {
    assert(vector.includes(token),"missing SVG token "+token);
  }
  if (output) await writeFile(path.join(output,"advanced.png"),advanced.image);
  for(const [field,value] of [["intervals",[[5,9]]],["weights",[1]],["gap",0]]) {
    assert((await call("update_controls",{baseRevision:revision,changes:[set("yAxis","Axis break",field,value)]})).isError);
  }
  assert.equal((await status()).revision, revision);
  console.log("Controls roundtrip, palette, mm/pt, pattern, value formatting and multiple axis breaks passed");

  await commit([set("bar","Bar color","Apple","#b02244")]);
  const custom = (await drawing()).figureData.bar["Bar color"];
  assert.equal(custom.Plum.value,palette[0]);
  assert.equal(custom.Orange.value,palette[1]);
  assert.equal(custom.Apple.value,"#b02244");
  const moved = await commit([
    set("bar","Orientation","type","horizontal"),set("bar","Color set","color","Set2"),
    set("xAxis","Label","text","Score"), set("yAxis","Label","text",""),
    set("xAxis","Tick","tickFormat",".2f"), set("xAxis","Grid","switch",true)
  ]);
  assert.equal((await drawing()).figureData.bar.Orientation.type.value,1);
  assert.match(String(await download("SVG")),/clipPath/);
  if (output) await writeFile(path.join(output,"horizontal.png"),moved.image);
  const restored = await run("restore_revision",{baseRevision:revision,revision:revision-2});
  assert.equal(restored.structuredContent.revision,++revision);
  assert.equal(restored.content[0].data,advanced.image.toString("base64"));
  assert.deepEqual((await drawing()).figureData, complex.figureData);

  const dates = "date,value\n12/10,22\n12/11,18.6\n12/12,22.2\n12/13,23.4\n12/14,23.3\n12/15,19.5\n12/16,19.4";
  await writeFile(workspace("week.csv"),dates);
  await commit([...horizontalLabels,set("bar","Pure color","fill","#3987B4"),
    set("bar","Bar color","12/13","#E67739"),set("bar","Bar text","switch",true)],"week.csv");
  const week = await drawing();
  assert.equal(week.figureData.bar["Bar color"]["12/12"].value,"#3987B4");
  assert.equal(week.figureData.bar["Bar color"]["12/13"].value,"#E67739");
  assert.equal((await controls({tab:"bar",group:"Bar color"})).total,8);
  await page.getByRole("checkbox",{name:/^允许 Agent 接收预览(和表头|、表头、图层和分组名称)$/}).uncheck();
  await page.waitForFunction(()=>!document.querySelector('.permit input, #agent-panel input[type="checkbox"]').checked);
  const hidden = await controls({limit:200});
  assert.equal(hidden.source,"defaults");
  assert.equal(hidden.controls.find(item=>item.path[2]==="font-size").preferredUnit,"pt");
  assert.equal(hidden.controls.find(item=>item.path[2]==="width" && item.path[0]==="canvas").preferredUnit,"mm");
  assert(!JSON.stringify(hidden).match(/12\/1[0-6]|3987B4|E67739/i));
  assert.equal((await get("describe_chart",{detail:"full"})).source,"defaults");
  const privateEdit = await run("update_controls",{baseRevision:revision, changes:[set("xAxis","Text style","rotate",10)]});
  assert.equal(privateEdit.content.length,1);
  assert.equal(privateEdit.structuredContent.revision,++revision);
  assert.equal((await drawing()).figureData.xAxis["Text style"].rotate.value,10);
  await page.getByRole("checkbox",{name:/^允许 Agent 接收预览(和表头|、表头、图层和分组名称)$/}).check();
  console.log("Linked color/orientation edits, advanced restore, direct draw and private discovery passed");

  // Log scales cannot use zero as the rectangular baseline.
  const log = await commit([set("yAxis","Axis","scale-type","log10"), set("yAxis","Tick","min-value",1),
    set("yAxis","Tick","max-value",100),set("yAxis","Tick","tickValues","1,10,100")]);
  if (output) await writeFile(path.join(output,"log.png"),log.image);
  const logSvg = String(await download("SVG"));
  assert.doesNotMatch(logSvg,/NaN|Infinity/);
  assert.equal((await controls({tab:"yAxis",field:"scale-type"})).controls[0].value,"log10");

  const dense = Array.from({length:2000},(_,i) => "S" + i + "," + (i%10+1));
  await writeFile(workspace("dense.csv"),["Label,Value",...dense].join("\n"));
  await commit([set("xAxis","Text style","switch",false)],"dense.csv");
  const query = {tab:"bar",group:"Bar color",limit:200};
  const head = await controls(query);
  assert.equal(head.controls.length,200);
  assert.equal(head.nextOffset,200);
  const next = await controls({...query,offset:head.nextOffset});
  assert.equal(next.nextOffset,400);
  assert.equal(next.revision,head.revision);
  assert.equal(next.controls[0].path[2],"S199");
  const tail = await controls({tab:"bar",group:"Bar color",offset:1999,limit:10});
  assert.equal(tail.total,2001);
  assert.equal(tail.nextOffset,undefined);
  assert.equal(tail.controls.at(-1).path[2],"S1999");
  await commit([set("bar","Bar color","S1999","#ee0077")]);
  const final = await controls({tab:"bar",field:"S1999"});
  assert.equal(final.controls[0].value,"#ee0077");
  console.log("Log axis and 2,000 dynamic per-label controls passed");

  // Initial controls must be atomic, just like changes on an existing chart.
  const failed = await call("draw_chart", {chartType:"barPlot", tables:[{role:"main",file:"example.xlsx"}], baseRevision:revision,
    changes:[set("bar","Pure color","fill","#123456"), set("bar","Bar color","Unknown","#654321")]});
  assert(failed.isError);
  assert.equal((await status()).revision,revision);
  assert.equal((await controls({tab:"bar",field:"S1999"})).controls[0].value,"#ee0077");

  const firstEdit = await commit([
    set("bar","Bar color","Orange","#2455A9"), set("bar","Pure color","fill","#198754"),
    set("bar","Bar text","switch",true), set("yAxis","Grid","switch",false),
    set("export","Global font style","font-family","Arial"),
    set("title","Title text","text","Fruit samples"), set("yAxis","Label","text","Score"),
    ...horizontalLabels
  ],"example.xlsx");
  const sample = await drawing();
  const f = sample.figureData;
  assert.equal(f.bar["Bar color"].Plum.value,"#198754");
  assert.equal(f.bar["Bar color"].Orange.value,"#2455A9");
  assert.equal(f.title.Title.switch.value,true);
  assert.equal(f.canvas.Margin.top.value,before.figureData.canvas.Margin.top.value);
  assert.equal(f.export["Global font style"].switch.value,true);
  assert.equal(f.xAxis["Text style"].rotate.value,0);
  if (output) {
    await writeFile(path.join(output,"example-chart.png"),firstEdit.image);
    await writeFile(path.join(output,"example-chart.json"),JSON.stringify(sample));
  }
  await commit([
    set("canvas","Margin","top",35), set("title","Title","switch",false),
    set("export","Global font style","switch",false), set("xAxis","Grid","switch",true),
    set("title","Title text","text","Hidden"), set("title","Background","height",38),
    set("export","Global font style","font-family","Calibri"), set("bar","Orientation","type","horizontal")
  ]);
  const overrides = (await drawing()).figureData;
  assert.equal(overrides.title.Title.switch.value,false);
  assert.equal(overrides.canvas.Margin.top.value,35);
  assert.equal(overrides.export["Global font style"].switch.value,false);
  assert.equal(overrides.xAxis.Grid.switch.value,true);
  await commit([set("title","Title text","text","")]);
  assert.equal((await drawing()).figureData.title.Title.switch.value,false);
  console.log("Atomic first draw, linked settings and explicit overrides passed");
  return edited;
}
