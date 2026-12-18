import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { startDiscovery } from "../discovery.mjs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdtemp, readFile, readdir, realpath, stat, symlink, writeFile, rm } from "node:fs/promises";
import WebSocket from "ws";
import { FileSession } from "../file-access/permissions.mjs";
import { fileReader } from "../file-access/input.mjs";
import { inspectPath } from "../file-access/path.mjs";
import { saveDrawing } from "../files.mjs";
import { createConnection } from "../connection.mjs";
import { chartPrompts, globalInstructions, parameterPrompts, toolPrompts } from "../prompts.mjs";
import { startClient } from "./client.mjs";

const origin = "https://chiplot.online";
const state = { revision: 0, versions: [], sharePreview: false };

async function workspace(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "chiplot-local-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return realpath(dir);
}
function endpoint({ port, token }) {
  return { url: "ws://127.0.0.1:" + port + "/canvas", token };
}
const discoveryUrl = "ws://127.0.0.1:17860/discover";
const protocol = "chiplot.discovery.v1";
async function discover(site = origin, address = discoveryUrl) {
  const socket = new WebSocket(address, protocol, { origin: site });
  const [message] = await once(socket, "message");
  const { type, instances } = JSON.parse(message);
  assert.equal(type, "instances");
  return { socket, instances };
}
async function confirm(call) {
  const { instance, url, connected } = JSON.parse((await call("get_canvas")).content[0].text);
  assert.equal(connected, false);
  assert.equal(url, origin + "/bar_plot.html");
  const { socket, instances } = await discover();
  try {
    const info = instances.find(item => item.id === instance.id);
    assert.deepEqual(info, { ...instance, connected: false });
    socket.send(JSON.stringify({ type: "confirm", id: info.id }));
    let response;
    do {
      const [reply] = await once(socket, "message");
      response = JSON.parse(reply);
    } while (response.type === "instances");
    assert.equal(response.type, "grant");
    assert.equal(response.id, info.id);
    return endpoint(response);
  } finally { socket.terminate(); }
}
async function pair(url, token, initial = state) {
  const socket = new WebSocket(url, { origin });
  await once(socket, "open");
  socket.send(JSON.stringify({ ...initial, type: "pair", protocol: 3, token }));
  return socket;
}

test("read only bounded regular input files, save to fresh JSON files", async t => {
  const dir = await workspace(t);
  await writeFile(path.join(dir, "表.csv"), "label,value\nTest,1");
  const access=new FileSession().request();
  const readInput=(root,name)=>fileReader(access)(root?path.join(root,name):name,4194304);
  assert.match(String((await readInput(dir, "表.csv")).bytes), /Test,1/);
  await symlink(path.join(dir, "表.csv"), path.join(dir, "link.csv"));
  await writeFile(path.join(dir, "big.xlsx"), Buffer.alloc(4194305));
  for (const bad of ["../表.csv", "x\\y.csv", "/tmp/file.xlsx", "link.csv", "big.xlsx", "not.exe", "absent.tsv"]) {
    await assert.rejects(readInput(dir, bad));
  }
  await assert.rejects(readInput(undefined, "表.csv"));
  const drawing = { plotType: "barPlot", originalData: { mainDataArr: [{type:"tsvStr",fileData:"x\\ty"}] }, figureData: { bar: {} }, styleData: {} };
  const save=async drawing=>saveDrawing({dir:inspectPath(dir,true),check(){},remember(){}},{revision:7,drawing,chartType:"barPlot"},undefined,access.refs).file;
  const output = await save(drawing);
  assert.equal(path.dirname(output), dir);
  assert.deepEqual(JSON.parse(await readFile(output)), drawing);
  assert.notEqual(output, await save(drawing));
  await assert.rejects(save({ ...drawing, plotType: "other" }));
});

test("a timed-out edit terminates its socket without replaying the command", async t => {
  const bridge = await createConnection(origin);
  t.after(() => bridge.close());
  const {url,token} = endpoint(bridge.issueGrant());
  const socket = await pair(url,token);
  await once(socket,"message");
  const commands = [];
  socket.on("message", data => commands.push(JSON.parse(data)));
  const closed = once(socket,"close");
  const sent = once(socket,"message");
  t.mock.timers.enable({apis:["setTimeout"]});
  const failed = assert.rejects(bridge.run({op:"update",baseRevision:0,
    connectionId:bridge.status().connectionId,onConflict:"retry_latest"}), {code:"RENDER_TIMEOUT"});
  await sent;
  t.mock.timers.tick(45000);
  await failed;
  t.mock.timers.reset();
  await closed;
  assert.equal(commands.length,1);
  assert(!("connectionId" in commands[0]));
});

test("single-use pairing, trusted origin, one writer and disconnect during an edit", { timeout: 10000 }, async t => {
  const bridge = await createConnection(origin);
  t.after(() => bridge.close());
  const { url, token } = endpoint(bridge.issueGrant());
  const wrong = new WebSocket(url, { origin: "https://not-chiplot.invalid" });
  const [error] = await once(wrong, "error");
  assert.match(error.message, /401|403/);
  const fake = await pair(url, "f".repeat(48));
  await once(fake, "close");
  const socket = await pair(url, token);
  const [response] = await once(socket, "message");
  const reconnect = JSON.parse(response).token;
  const first = bridge.status();
  assert.notEqual(reconnect, token);
  assert.throws(() => bridge.issueGrant(), /already connected/);
  const extra = await pair(url, reconnect);
  await once(extra, "close");
  await assert.rejects(bridge.run({ op: "update", connectionId:first.connectionId, baseRevision: 1 }), /changed/);
  const pending = assert.rejects(bridge.run({ op: "preview" }), /disconnected/);
  await assert.rejects(bridge.run({ op: "preview" }), /busy/);
  socket.close();
  await pending;
  const replay = await pair(url, token);
  await once(replay, "close");
  const resumed = await pair(url, reconnect);
  const [paired] = await once(resumed, "message");
  const final = JSON.parse(paired).token;
  assert.notEqual(first.connectionId, bridge.status().connectionId);
  assert.equal(first.revision, bridge.status().revision);
  await assert.rejects(bridge.run({ op: "update", baseRevision: first.revision,
    connectionId: first.connectionId, onConflict: "retry_latest" }), {code:"CONNECTION_CHANGED"});
  resumed.send(JSON.stringify({ type: "disconnect" }));
  await once(resumed, "close");
  const revoked = await pair(url, final);
  await once(revoked, "close");
  assert.equal(bridge.status().connected, false);
});

test("stdio discovery and paired MCP roundtrip only return permitted data", { timeout: 12000 }, async t => {
  const dir = await workspace(t);
  const csv = "Label,Score\nOrange,18";
  await writeFile(path.join(dir, "test.csv"), csv);
  const { client, call } = await startClient(dir);
  t.after(() => client.close());
  const tools = (await client.listTools()).tools;
  assert.equal(client.getServerVersion().version, "0.4.13");
  const instructions = client.getInstructions();
  assert.equal(instructions, globalInstructions);
  assert.deepEqual(Object.fromEntries(tools.map(tool => [tool.name, tool.description])), toolPrompts);
  const schemas = JSON.stringify(tools.map(tool => tool.inputSchema));
  assert(!schemas.includes("baseRevision"));
  for(const name of ["draw_chart","update_controls","restore_revision","save_json","create_layout","export_figure"]){
    const tool=tools.find(t=>t.name===name)
    assert(tool.inputSchema.required.includes("base"))
    assert.equal(!!tool.inputSchema.properties.onConflict,name==="update_controls")
  }
  for(const name of ["draw_chart","update_controls"]){
    const change=tools.find(t=>t.name===name).inputSchema.properties.changes.items
    assert(change.properties.id&&change.properties.path&&change.properties.targets)
    assert.deepEqual(change.properties.op.enum,["set","add","multiply","step","reset","copy"])
  }
  for(const term of ["open_in_codex","Never expose","No redirect servers","waitMs=5000","structuredContent.base","PNG inline","sharing is off","repair data","approval","cancellation","export_figure"])assert(instructions.includes(term))
  assert.deepEqual(tools.map(t => t.name).sort(), [
    "create_layout", "describe_chart", "draw_chart", "export_figure", "get_canvas", "get_controls", "get_preview", "inspect_table",
    "list_chart_types", "manage_layers", "open_canvas", "restore_revision", "save_json", "update_controls"
  ]);
  const { charts } = JSON.parse((await call("list_chart_types")).content[0].text);
  assert.deepEqual(Object.keys(chartPrompts).sort(), charts.map(chart => chart.chartType).sort());
  assert.deepEqual(charts.map(c=>c.name),["柱状图","网络图"]);
  assert(charts.every(c=>c.summary && !c.page && !c.tables));
  const schema = tools.find(tool => tool.name === "draw_chart").inputSchema;
  assert.deepEqual([...schema.required].sort(), ["base"]);
  assert(schema.properties.tables && schema.properties.drawingFile && schema.properties.layers);
  const layerSchema = tools.find(tool => tool.name === "manage_layers").inputSchema;
  assert.deepEqual(layerSchema.properties.action.enum,["list","describe","validate","apply","list_tables","describe_table"]);
  assert.equal(layerSchema.properties.limit.maximum,200);
  assert(!layerSchema.properties.onConflict);
  assert.match(instructions,/manage_layers/);
  for (const key of ["file","data","sheet","columns","prepare"]) assert(!(key in schema.properties));
  assert(!("style" in schema.properties));
  assert.equal(schema.additionalProperties, false);
  const spec = JSON.parse((await call("describe_chart", { chartType: "barPlot",detail:"full" })).content[0].text);
  assert.equal(spec.connected, false);
  assert.equal(spec.draw, "draw_chart");
  assert.equal(spec.layers[0].type,"categoryColorBlock");
  assert.equal(spec.layerTypes[0].relation.type,"subset");
  const network = JSON.parse((await call("describe_chart",{chartType:"networkPlot",detail:"full"})).content[0].text);
  assert.deepEqual(network.tables.map(t=>t.role),["nodes","edges"]);
  assert.equal(network.limits.tables,16);
  assert.equal(network.limits.cells,250000);
  assert.equal(network.relations.length,2);
  assert.equal(network.page,"/network_plot.html");
  const guide = chartPrompts.barPlot;
  assert.equal(spec.input.source, guide.input.source);
  assert.deepEqual(spec.input.dataExample, guide.input.dataExample);
  assert.equal(spec.controls, guide.controls);
  assert.equal(spec.dynamic, guide.dynamic);
  assert.deepEqual(spec.example, guide.example);
  assert(!instructions.includes(guide.dynamic));
  assert(!JSON.stringify(tools).includes(guide.dynamic));
  assert((await call("describe_chart", {chartType:"heatmap"})).isError);
  assert.equal((await call("get_preview")).isError, true);
  // --manual must still return the launch URL for clients requesting system.
  const manual = new URL((await call("open_canvas", {chartType:"barPlot",target:"system"})).content[0].text);
  assert.equal(manual.origin + manual.pathname, origin + "/bar_plot.html");
  assert.match(manual.hash, /^#chiplot=/);
  const launch = new URL((await call("open_canvas", {chartType:"barPlot",target:"embedded"})).content[0].text);
  assert.equal(launch.pathname, "/bar_plot.html");
  assert.equal(launch.search, "");
  assert.match(launch.hash, /^#chiplot=[a-f0-9-]{36}\.[a-f0-9]{48}$/);
  const { url, token } = await confirm(call);
  const marker = launch.hash.split(".")[1];
  const start = async value => {
    const tab = new WebSocket(url, { origin });
    await once(tab,"open");
    tab.send(JSON.stringify({ ...state, type:"launch", protocol: 3, chartType:"barPlot", token, marker:value }));
    return tab;
  };
  const wrong = await start("0".repeat(48));
  await once(wrong,"close");
  const superseded = await start(manual.hash.split(".")[1]);
  await once(superseded, "close");
  const waiting=call("get_canvas",{waitMs:2000,includeGuide:true});
  await sleep(20);
  const socket = await start(marker);
  await once(socket, "message");
  t.after(() => socket.terminate());
  const ready=await waiting;
  assert(ready.structuredContent.connected);
  assert(!ready.structuredContent.guide);
  assert.equal(JSON.parse(ready.content[0].text).guide.chartType,"barPlot");
  assert.equal((await call("open_canvas",{chartType:"网络图"})).structuredContent.code,"CHART_CONNECTION_CONFLICT");
  const reused = JSON.parse((await call("open_canvas", {chartType:"barPlot",target:"embedded"})).content[0].text);
  assert.equal(reused.connected, true);
  assert.equal(reused.url, origin + "/bar_plot.html");
  // A pre-0.4.5 page must never receive a command it might treat as
  // an ordinary redraw, including when input files have not been opened.
  const initialLayer={type:"categoryColorBlock",target:"category",source:{table:"main",key:"Label",columns:["Treatment"]}};
  for (const [name,request] of [
    ["manage_layers",{action:"list"}],
    ["manage_layers",{action:"apply",baseRevision:0,operations:[{op:"hide",layerId:crypto.randomUUID()}]}],
    ["draw_chart",{chartType:"barPlot",baseRevision:0,tables:[{role:"main",name:"main",file:"missing.csv"}],layers:[initialLayer]}]
  ]) assert.equal((await call(name,request)).structuredContent.code,"LAYER_UNSUPPORTED");
  const input = {tables:[{role:"main",file:"test.csv"}],baseRevision:0};
  const draw = {...input, chartType:"barPlot"};
  for (const invalid of [
    input, {chartType:"barPlot",baseRevision:0,data:csv}, {...input, chartType:"heatmap"}, {...draw, style:{color:"#123456"}},
    {...draw, columns:{label:"x",value:"y"}}, {...draw, prepare:{missing:"drop"}},
    {...draw, drawingFile:"drawing.json"}, {...draw, file:"../test.csv"}, {...draw, data:csv}, {...draw, sheet:"Sheet1"},
    {chartType:"barPlot",baseRevision:0}
  ]) assert((await call("draw_chart", invalid)).isError);
  const missing = await client.callTool({name:"draw_chart",arguments:draw});
  assert.equal(missing.structuredContent.code,"VALIDATION_ERROR");
  const wrongId = await call("draw_chart",{...draw,connectionId:crypto.randomUUID()});
  assert.equal(wrongId.structuredContent.code,"CONNECTION_CHANGED");
  const messages = [];
  socket.on("message", (data, binary) => {
    if (binary) {
      assert.equal(data.toString(), csv);
      socket.send(JSON.stringify({ ...state, revision: 1, versions: [1], type: "done", id: messages[0].id }));
    } else messages.push(JSON.parse(data));
  });
  const result = await call("draw_chart", { ...draw, changes:spec.example });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].op, "draw");
  assert.equal(messages[0].chartType, "barPlot");
  assert.deepEqual(messages[0].changes,spec.example);
  assert(!("style" in messages[0]));
  assert.equal(result.content.length, 1);
  assert.equal(result.structuredContent.revision, 1);
  assert.match(result.content[0].text,/sharing is off/);
  assert(!JSON.stringify(result).includes(csv));
  assert.equal((await call("update_controls", { baseRevision: 0, changes: spec.example })).isError, true);
});

test("inline tables require no file grants, travel once as bytes and return only the PNG", {timeout:12000}, async t => {
  const { client, call } = await startClient();
  t.after(() => client.close());
  const status = JSON.parse((await call("get_canvas")).content[0].text);
  assert(status.fileAccess.localPaths && status.fileAccess.fileReferences);
  assert.equal(status.fileAccess.defaultOutput,null);
  const {url,token} = await confirm(call);
  const initial = {...state, chartType:"barPlot", sharePreview:true};
  const socket = await pair(url,token,initial);
  await once(socket,"message");
  t.after(() => socket.terminate());
  const connected = (await call("get_canvas")).structuredContent;
  const commands = [], frames = [];
  socket.on("message", (data,binary) => {
    if (!binary) return commands.push(JSON.parse(data));
    const revision = frames.push(data.toString());
    socket.send(JSON.stringify({...initial, type:"done", id:commands.at(-1).id, revision,
      versions:[revision], png:"iVBORw0KGgo=", drawing:{private:true}}));
  });
  const draw = (data, {baseRevision=0,changes,...options}={}) => call("draw_chart",{
    chartType:"barPlot",baseRevision,tables:[{role:"main",data,...options}],changes});
  for (const invalid of [[], "   ", [["x","y"]], [["x","y"],["private",true]], [["x","y"],["private"]],
    [["x",""],["private",2]], [[123,"y"],["private",1]], [["x","y"],["private",{}]]]) {
    const result = await draw(invalid);
    assert(result.isError);
    assert(!JSON.stringify(result).includes("private"));
  }
  assert((await draw("x,y\na,2",{sheet:"Sheet1"})).isError);
  assert((await draw("x,y\na,2",{file:"a.csv"})).isError);
  assert((await draw("x,y\na,2",{tables:{metadata:{data:"x,group\na,A"}}})).isError);
  assert((await draw([["x","y"],...Array(2001).fill(["a",1])])).isError);
  assert((await draw("x,y\n"+"温".repeat(1400000)+",1")).isError);
  assert((await draw([["x","y"],['"'.repeat(2100000),2]])).isError);
  assert.equal(commands.length,0);
  const data = [["标签","温度"],['a,"b"\nc',0],["missing",null],["c",-1.25]];
  const csv = '标签,温度\n"a,""b""\nc",0\nmissing,\nc,-1.25';
  for (const [baseRevision,source] of [data,csv].entries()) {
    const result = await draw(source,{baseRevision,changes:[]});
    assert.deepEqual(result.content,[{type:"image",mimeType:"image/png",data:"iVBORw0KGgo="}]);
    assert.equal(result.structuredContent.revision,baseRevision+1);
    assert.equal(result.structuredContent.connectionId,connected.connectionId);
    assert(!("drawing" in result.structuredContent));
    assert(!("previewPath" in result.structuredContent));
    const cmd = commands.at(-1);
    assert.equal(cmd.sources[0].name,"inline.csv");
    assert.equal(cmd.bytes,Buffer.byteLength(csv));
    assert(!("data" in cmd || "file" in cmd || "changes" in cmd));
    assert.equal(frames.at(-1),csv);
  }
  assert((await draw(csv)).isError);
  assert((await call("save_json",{baseRevision:2})).isError);
  assert.equal(commands.length,2);
});

test("Codex can embed a shared PNG in the final reply without an export directory", async t => {
  const temp = await workspace(t);
  const {client,call} = await startClient(undefined,origin,{name:"Codex",temp});
  t.after(() => client.close());
  const {url,token} = await confirm(call);
  const initial = {...state,chartType:"barPlot",sharePreview:true,revision:1,versions:[1]};
  const socket = await pair(url,token,initial);
  t.after(() => socket.terminate());
  await once(socket,"message");
  let sharePreview = true;
  let png = "iVBORw0KGgoAAA==";
  socket.on("message",bytes=>{
    const {id,op} = JSON.parse(bytes);
    assert.equal(op,"preview");
    socket.send(JSON.stringify({...initial,type:"done",id,sharePreview,png}));
  });
  const first = await call("get_preview");
  const attachment = first.structuredContent.previewPath;
  assert.equal(path.dirname(attachment),temp);
  assert.equal(path.extname(attachment),".png");
  assert.equal(first.content.length,1);
  assert.equal((await readFile(attachment)).toString("base64"),first.content[0].data);
  if (process.platform !== "win32") assert.equal((await stat(attachment)).mode & 0o077,0);
  png = "iVBORw0KGgoBAA==";
  const second = await call("get_preview");
  assert.notEqual(second.structuredContent.previewPath,attachment);
  assert.equal((await readFile(attachment)).toString("base64"),first.content[0].data);
  sharePreview = false;
  const hidden = await call("get_preview");
  assert.equal(hidden.structuredContent.preview,"canvas only");
  assert(!("previewPath" in hidden.structuredContent));
  assert.deepEqual(hidden.content.map(item=>item.type),["text"]);
  assert.equal((await readdir(temp)).length,2);
  await rm(temp,{recursive:true,force:true});
  sharePreview = true;
  const fallback = await call("get_preview");
  assert.equal(fallback.content[0].data,png);
  assert(!("previewPath" in fallback.structuredContent));
});

test("control discovery only forwards validated metadata and updates use one versioned command", { timeout: 12000 }, async t => {
  const { client, call } = await startClient(await workspace(t));
  t.after(() => client.close());
  const { url, token } = await confirm(call);
  const initial = { ...state, revision: 3, versions: [3], chartType: "barPlot" };
  const socket = await pair(url, token, initial);
  t.after(() => socket.terminate());
  await once(socket, "message");
  const rotation = ["xAxis","Text style","rotate"];
  const changes = [{path:rotation,value:0}, {path:["xAxis","Text style","text-anchor"],value:"middle"}];
  const commands = [];
  let catalog;
  socket.on("message", data => {
    const message = JSON.parse(data);
    commands.push(message);
    const result = message.op === "controls" ? { catalog } : { revision:4,versions:[3,4] };
    socket.send(JSON.stringify({ type:"done", id:message.id, ...initial, ...result }));
  });
  const entry = {path:rotation,type:"number",value:-45,unit:"deg"};
  catalog = {source:"current",total:1,controls:[entry]};
  assert((await call("get_controls")).isError, "private canvas must not expose current values");
  catalog = {source:"defaults",total:1,controls:[{...entry,value:{unexpected:true}}]};
  assert((await call("get_controls")).isError);
  catalog = {source:"defaults",total:1,controls:[{...entry,rawData:"hidden",preferredUnit:"pt"}],originalData:"hidden"};
  const page = await call("get_controls",{tab:"xAxis",limit:200});
  assert.deepEqual(JSON.parse(page.content[0].text),{
    chartType:"barPlot",revision:3,versions:[3],connectionId:page.structuredContent.connectionId,source:"defaults",total:1,controls:[entry]
  });
  assert.equal(commands.at(-1).chartType,"barPlot");
  assert.deepEqual(commands.at(-1).query,{tab:"xAxis",limit:200});
  for (const bad of [
    {path:["xAxis","Text style"],value:0}, {path:["bar","__proto__","value"],value:true},
    {path:rotation,value:{value:123}}, {path:rotation,value:12,event:"save"}
  ]) assert((await call("update_controls",{baseRevision:3,changes:[bad]})).isError);
  assert((await call("update_controls",{baseRevision:2,changes})).isError);
  assert((await call("get_controls",{limit:201})).isError);
  assert.equal(commands.length,3);
  const saved = await call("update_controls",{baseRevision:page.structuredContent.revision,changes});
  assert.equal(commands.length,4);
  assert.deepEqual(commands[3].changes,changes);
  assert.equal(commands[3].op,"update");
  assert.equal(commands[3].bytes,0);
  assert.deepEqual(saved.structuredContent,{connectionId:page.structuredContent.connectionId,chartType:"barPlot",revision:4,versions:[3,4],preview:"canvas only"});
});

async function eventually(fn) {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await sleep(50);
  }
  assert.fail("Discovery did not reach expected state");
}

test("occupied port fails closed, recovers, then isolates origins and hands off without losing a drawing", { timeout: 18000 }, async t => {
  const block = createServer(socket => socket.destroy()).listen(0, "127.0.0.1");
  await once(block, "listening");
  t.after(() => block.close());
  const port = block.address().port;
  const address = "ws://127.0.0.1:" + port + "/discover";
  const local = "http://127.0.0.1:4173";
  async function launch(site) {
    const canvas = await createConnection(site);
    const service = await startDiscovery(site, canvas, port);
    service.identify("codex-cli");
    const stop = () => { service.close(); canvas.close(); };
    t.after(stop);
    return { canvas, service, stop, id: service.status().instance.id };
  }
  const leader = await launch(origin);
  await eventually(() => leader.service.status().discovery === "port_conflict");
  assert.equal(leader.canvas.status().connected, false);
  block.close();
  await eventually(() => leader.service.status().discovery === "ready");
  for (const [url, version, opts] of [
    [address, protocol, { origin: "https://example.org" }],
    [address, protocol, { origin, headers:{ Host:"example.org" } }],
    [address, protocol, {}],
    [address + "?invalid", protocol, { origin }],
    [address, "chiplot.discovery.v0", { origin }]
  ]) {
    const [error] = await once(new WebSocket(url, version, opts), "error");
    assert.match(error.message, /401|403/);
  }
  const other = await launch(local);
  const follower = await launch(origin);
  await eventually(() => [other, follower].every(item => item.service.status().discovery === "ready"));
  const { socket, instances } = await discover(origin, address);
  t.after(() => socket.terminate());
  assert.deepEqual(instances.map(item => item.id), [leader.id, follower.id]);
  assert.deepEqual(Object.keys(instances[0]).sort(), ["client", "connected", "id", "name", "started"]);
  assert.equal(instances[0].client, "Codex");
  const dev = await discover(local, address);
  assert.deepEqual(dev.instances.map(item => item.id), [other.id]);
  dev.socket.terminate();
  const claim = async id => {
    socket.send(JSON.stringify({ type: "confirm", id }));
    return JSON.parse((await once(socket, "message"))[0]);
  };
  assert.equal((await claim(other.id)).type, "unavailable");
  const { url, token } = endpoint(await claim(follower.id));
  const direct = await pair(url, token);
  t.after(() => direct.terminate());
  await once(direct, "message");
  assert.equal(leader.canvas.status().connected, false);
  assert.equal(follower.canvas.status().connected, true);
  const gone = once(socket, "close");
  leader.stop();
  await gone;
  await eventually(async () => {
    try {
      const next = await discover(origin, address);
      next.socket.terminate();
      return next.instances.length === 1 && next.instances[0].id === follower.id && next.instances[0].connected;
    } catch { return false; }
  });
  const done = follower.canvas.run({ op: "preview" });
  const command = JSON.parse((await once(direct, "message"))[0]);
  direct.send(JSON.stringify({ type: "done", id: command.id, ...state }));
  assert.equal((await done).revision, 0);
});

test("protocol v2 cannot pair with a v3 editor", async t => {
  const bridge = await createConnection(origin);
  t.after(()=>bridge.close());
  const {url, token}=endpoint(bridge.issueGrant());
  const socket=new WebSocket(url,{origin});
  await once(socket,"open");
  socket.send(JSON.stringify({...state,type:"pair",protocol:2,token}));
  const [code,reason]=await once(socket,"close");
  assert.equal(code,1002);
  assert.match(String(reason),/protocol 3/);
  assert.equal(bridge.status().connected,false);
});

test("stdio file workflow keeps paths off v3, elicits once, verifies JSON and revokes references", {timeout:25000},async t=>{
  const dir=await workspace(t);
  const file=path.join(dir,"原始 表 (1).csv");
  const csv="label,value\nA,1";
  await writeFile(file,csv);
  const messages=[];
  let grant=true;
  const {client,call}=await startClient(dir,origin,{approve:({message})=>{messages.push(message);return grant;}});
  t.after(()=>client.close());
  const base={...state,chartType:"barPlot",revision:1,versions:[1],sharePreview:true};
  const {url,token}=await confirm(call);
  const socket=await pair(url,token,base);
  await once(socket,"message");
  t.after(()=>socket.terminate());
  const commands=[];
  const drawing={plotType:"barPlot",originalData:{mainDataArr:[{type:"tsvStr",fileData:"x\ty\nA\t1"}]},
    figureData:{bar:{}},styleData:{}};
  let revision=1;
  socket.on("message",(data,binary)=>{
    assert(!data.includes(dir));
    if(!binary) {
      const command=JSON.parse(data);
      commands.push(command);
      for (const k of ["outputPath","outputDir","fileName","fileRef","pick","userApproved"]) assert(!data.includes(k));
      if (command.bytes) return;
    }
    const {id,op}=commands.at(-1);
    if (op==="draw") revision++;
    socket.send(JSON.stringify({...base,type:"done",id,revision,versions:[revision],
      ...(op==="inspect"?{table:{sheets:[],columns:["label","value"],rows:1}}:
          op==="draw"?{png:"iVBORw0KGgo="}:{drawing})}));
  });
  const status=(await call("get_canvas")).structuredContent;
  assert.equal(status.fileAccess.defaultOutput,"downloads/ChiPlot");
  assert.deepEqual(await readdir(dir),[path.basename(file)]);
  const inspected=await call("inspect_table",{file});
  assert.deepEqual(JSON.parse(inspected.content[0].text).columns,["label","value"]);
  const {fileRef}=inspected.structuredContent;
  assert.match(fileRef,/^f_/);
  assert(!JSON.stringify(inspected).includes(dir));
  const first=await call("draw_chart",{chartType:"barPlot",baseRevision:revision,tables:[{role:"main",file:{fileRef}}]});
  assert.deepEqual(first.structuredContent.sources,[{fileRef,tableIndex:0}]);
  assert.equal(commands.at(-1).sources[0].name,path.basename(file));
  const save=(extra={})=>call("save_json",{baseRevision:revision,...extra});
  const restore=drawingFile=>call("draw_chart",{chartType:"barPlot",baseRevision:revision,drawingFile});
  const saved=await save();
  const original=saved.content[0].text;
  assert.equal(original,path.join(dir,"ChiPlot","bar-v2.json"));
  assert.equal((await restore({fileRef:saved.structuredContent.fileRef})).structuredContent.revision,3);
  assert.equal((await restore(original)).structuredContent.revision,4);
  assert.equal(messages.length,0);
  const exact=path.join(dir,"指定.json");
  assert.equal((await save({outputPath:exact})).content[0].text,exact);
  assert(messages[0].includes(dir));
  assert.equal((await save({fileName:"指定",outputDir:dir})).content[0].text,path.join(dir,"指定 (1).json"));
  assert.equal(messages.length,1);
  const previous=commands.length;
  await writeFile(original,JSON.stringify(drawing)+" ");
  assert.equal((await restore({fileRef:saved.structuredContent.fileRef})).structuredContent.code,"FILE_CHANGED");
  grant=false;
  assert.equal((await restore(original)).structuredContent.code,"FILE_PERMISSION_DENIED");
  assert.equal(commands.length,previous);
  grant=true;
  assert.equal((await restore(original)).structuredContent.revision,5);
  assert.equal((await restore(original)).structuredContent.revision,6);
  assert.equal(messages.length,3);
  await writeFile(original,'{"secret":"private"}');
  const bad=await restore(original);
  assert.equal(bad.structuredContent.code,"DRAWING_FILE_INVALID");
  assert(!JSON.stringify(bad).includes("private"));
  assert((await save({skipConfirmation:true})).isError);
  const closed=once(socket,"close");
  socket.send(JSON.stringify({type:"disconnect"}));
  await closed;
  const fresh=await confirm(call);
  const tab=await pair(fresh.url,fresh.token,{...base,revision,versions:[revision]});
  await once(tab,"message");
  t.after(()=>tab.terminate());
  await call("get_canvas");
  assert.equal((await call("inspect_table",{file:{fileRef}})).structuredContent.code,"FILE_REFERENCE_EXPIRED");
  grant=false;
  assert.equal((await save({outputDir:dir})).structuredContent.code,"FILE_PERMISSION_DENIED");
});

test("a lost reply reconciles the exact operation without resubmission",async t=>{
  const bridge=await createConnection(origin)
  t.after(()=>bridge.close())
  const {url,token}=endpoint(bridge.issueGrant())
  const initial={...state,operationStatus:1}
  const socket=await pair(url,token,initial)
  await once(socket,'message')
  const request={op:'update',baseRevision:0,connectionId:bridge.status().connectionId}
  const sent=once(socket,'message')
  t.mock.timers.enable({apis:['setTimeout']})
  const lost=assert.rejects(bridge.run(request),{code:'OPERATION_UNCERTAIN'})
  const [raw]=await sent
  const {id}=JSON.parse(raw)
  t.mock.timers.tick(45000)
  await lost
  t.mock.timers.reset()
  await assert.rejects(bridge.run(request),{code:'OPERATION_UNCERTAIN'})
  socket.once('message',data=>{
    const sync=JSON.parse(data)
    assert.equal(sync.op,'sync')
    socket.send(JSON.stringify({...initial,type:'done',id:sync.id,revision:1,versions:[1],operations:[{id,base:0,revision:1,status:'committed'}]}))
  })
  await bridge.run({op:'sync'})
  assert.deepEqual(bridge.status().outcome,{baseRevision:0,revision:1,status:'committed'})
  await assert.rejects(bridge.run(request),{code:'REVISION_CONFLICT'})
})
