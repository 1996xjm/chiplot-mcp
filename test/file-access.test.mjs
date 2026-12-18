import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, realpath, writeFile, rm, symlink, mkdir, copyFile, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { chartSpec } from "../charts.mjs";
import { packInput } from "../tables.mjs";
import { localPath } from "../file-access/path.mjs";
import { dialogs } from "../file-access/dialogs.mjs";
import { FileSession } from "../file-access/permissions.mjs";
import { References } from "../file-access/references.mjs";
import { validateDrawing } from "../file-access/input.mjs";

const bar=chartSpec("barPlot"),network=chartSpec("networkPlot");
const book=fileURLToPath(new URL("../examples/network_example.xlsx",import.meta.url));
const uri=p=>pathToFileURL(p).href;
const draw=(session,file)=>packInput(session.request(),bar,{tables:[{role:"main",file}]});
async function workspace(t) {
  const dir=await realpath(await mkdtemp(join(tmpdir(),"cp-049-")));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
test("legacy flags stop before discovery, with migration instructions",()=>{
  for (const args of [["--input-dir","secret"],["--output-dir=secret"]]) {
    const r=spawnSync(process.execPath,[fileURLToPath(new URL("../server.mjs",import.meta.url)),...args],{encoding:"utf8",timeout:4000});
    assert.equal(r.status,1);
    assert.match(r.stderr,/Remove both flags/);
    assert(!r.stderr.includes("secret"));
  }
});
test("local absolute paths and URI parsing reject traversal, devices and remote hosts",()=>{
  assert.equal(localPath("file:///C:/My%20Data/a.xlsx","win32"),"C:\\My Data\\a.xlsx");
  assert.equal(localPath("C:\\Data\\a.xlsx","win32"),"C:\\Data\\a.xlsx");
  assert.equal(localPath("file:///home/test/1%20A.csv","linux"),"/home/test/1 A.csv");
  for(const value of ["C:relative.csv","C:\\CON.csv","C:\\folder.\\a.csv","\\\\?\\C:\\a.csv","\\\\host\\share\\a.csv","C:\\x:alt.csv","file://host/C:/data.csv"])
    assert.throws(()=>localPath(value,"win32"),{code:"FILE_PATH_INVALID"});
  for(const value of ["name.csv","../case.csv","//host/file.csv","~/x.csv","/tmp/../a.csv","file:///a/%2E%2E/b.csv","https://example.org/x.csv","/tmp/a\u0000.csv","/proc/1/fd/0","file:///tmp/x.csv?private"])
    assert.throws(()=>localPath(value,"linux"),{code:"FILE_PATH_INVALID"});
});
test("deduplicate a picker by key, canonical path and URI, keep paths and fileRef local",async t=>{
  const root=await workspace(t);
  const file=join(root,"基因 表(1).XLSX");
  await copyFile(book,file);
  let count=0;
  const session=new FileSession(dialogs(null,async()=>{count++;return file;}));
  const pick={pick:true,key:"same",format:"xlsx"};
  const pair=(a,b)=>packInput(session.request(),network,{tables:[
    {role:"nodes",sheet:"Nodes",file:a},{role:"edges",sheet:"Edges",file:b}
  ]});
  for(const args of [[pick,pick],[file,uri(file)]]) {
    const result=await pair(...args);
    const refs=result.remember();
    assert.equal(result.manifest.sources.length,1);
    assert.equal(result.manifest.sources[0].name,"基因 表(1).XLSX");
    assert.equal(refs[0].fileRef,refs[1].fileRef);
    assert(!JSON.stringify(result.manifest).includes(root));
    assert(!JSON.stringify(result.manifest).includes("fileRef"));
    assert.equal((await pair({fileRef:refs[0].fileRef},file)).manifest.sources.length,1);
  }
  assert.equal(count,1);
  const other=join(root,"b");
  await mkdir(other);
  const second=join(other,"基因 表(1).XLSX");
  await copyFile(file,second);
  assert.equal((await pair(file,second)).manifest.sources.length,2);
});
test("references are connection scoped, bounded and detect replacement even at equal size",async t=>{
  const dir=await workspace(t), file=join(dir,"test.csv");
  await writeFile(file,"x,y\nA,1");
  const s=new FileSession(), ref=(await draw(s,file)).remember()[0].fileRef;
  await assert.rejects(draw(new FileSession(),{fileRef:ref}),{code:"FILE_REFERENCE_EXPIRED"});
  await writeFile(join(dir,"b.csv"),"x,y\nA,2");
  await rename(join(dir,"b.csv"),file);
  await assert.rejects(draw(s,{fileRef:ref}),{code:"FILE_CHANGED"});
  s.close();
  const refs=new References();
  const first=refs.remember({path:"0",stamp:"0",hash:"0"});
  for(let i=1;i<=64;i++) refs.remember({path:String(i),stamp:"s",hash:"x"});
  assert.throws(()=>refs.get(first),{code:"FILE_REFERENCE_EXPIRED"});
});
test("reject symlinked parents, mismatched binary files and non-table paths",async t=>{
  const dir=await workspace(t), session=new FileSession();
  await symlink(dir,join(dir,"proxy"),"dir");
  await writeFile(join(dir,"file.csv"),Buffer.from([255,0,1]));
  await writeFile(join(dir,"fake.xlsx"),"PK\u0003\u0004hello");
  for(const name of ["proxy/file.csv","file.csv","fake.xlsx","file.txt","file.xlsm","file.json","absent.tsv"])
    await assert.rejects(draw(session,join(dir,name)),e=>!!e.code && !e.message.includes(dir));
});
test("workspace boundaries apply to direct paths while explicit selection grants only that file",async t=>{
  const dir=await workspace(t);
  const ui=dialogs({getClientCapabilities:()=>({roots:{}}),listRoots:async()=>({roots:[{uri:uri(dir)}]})},async()=>book);
  const s=new FileSession(ui);
  await assert.rejects(draw(s,book),{code:"FILE_ACCESS_DENIED"});
  const ref=(await draw(s,{pick:true})).remember()[0].fileRef;
  assert.equal((await draw(s,{fileRef:ref})).manifest.sources.length,1);
});
test("reject arbitrary JSON, mismatched charts and unsafe nested keys",()=>{
  for(const input of ["not JSON",'{"secret":1}','{"plotType":"networkPlot"}','{"x":{"__proto__":{}}}'])
    assert.throws(()=>validateDrawing(Buffer.from(input),bar),{code:"DRAWING_FILE_INVALID"});
});
