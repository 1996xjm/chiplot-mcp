import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, readdirSync, rmSync, readFileSync, writeFileSync, renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { destination, stageOutput } from "../file-access/output.mjs";
import { FileSession } from "../file-access/permissions.mjs";
import { locations,downloads } from "../file-access/downloads.mjs";

function fixture(t) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),"cp-output-")));
  t.mock.method(locations,"downloads",()=>downloads(()=>root));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const confirms=[];
  const session=new FileSession({confirm:async(_,p)=>{confirms.push(p);}});
  const target=args=>destination(session.request(),args);
  return {target,root,confirms};
}
function commit(target,name,batch=false) {
  const tx=stageOutput(target);
  try {
    writeFileSync(join(tx.stage,batch?"inner.svg":name),"test",{flag:"wx"});
    return tx.publish(name,batch);
  } finally {tx.dispose();}
}
test("single and batch publications never replace existing files or directories",async t=>{
  const {target,root,confirms}=fixture(t);
  const dir=join(root,"ChiPlot");
  assert.deepEqual(readdirSync(root),[]);
  const out=await target({});
  writeFileSync(join(dir,"A.svg"),"original");
  assert.equal(commit(out,"A.svg"),join(dir,"A (1).svg"));
  assert.equal(commit(out,"A.svg"),join(dir,"A (2).svg"));
  assert.equal(readFileSync(join(dir,"A.svg"),"utf8"),"original");
  mkdirSync(join(dir,"批次-v1"));
  assert.equal(commit(out,"批次-v1",true),join(dir,"批次-v1 (1)"));
  assert.deepEqual(readdirSync(join(dir,"批次-v1")),[]);
  assert.deepEqual(confirms,[]);
});
test("custom permissions are bound to exact directory identity, not children or replacements",async t=>{
  const {target,root,confirms}=fixture(t);
  const outputDir=join(root,"papers"), child=join(outputDir,"draft");
  mkdirSync(child,{recursive:true});
  const first=await target({outputDir});
  commit(first,"a.svg");
  commit(await target({outputDir}),"b.svg");
  assert.deepEqual(confirms,[outputDir]);
  commit(await target({outputDir:child}),"c.svg");
  renameSync(outputDir,join(root,"old"));
  mkdirSync(outputDir);
  assert.throws(()=>commit(first,"d.svg"),{code:"OUTPUT_DIRECTORY_INVALID"});
  commit(await target({outputDir}),"d.svg");
  assert.deepEqual(confirms,[outputDir,child,outputDir]);
  symlinkSync(outputDir,join(root,"alias"),"dir");
  await assert.rejects(target({outputDir:join(root,"alias")}),{code:"OUTPUT_DIRECTORY_INVALID"});
});
test("destination combinations fail before permission prompts or filesystem changes",async t=>{
  const {root,target,confirms}=fixture(t);
  const outputPath=join(root,"a.json");
  for(const args of [{outputPath,fileName:"a"},{outputPath,outputDir:root},{outputPath:"a.json"},
    {outputPath,outputs:[{format:"svg"}]},{outputPath:join(root,"a.png"),outputs:[{format:"png"},{format:"png"}]},
    {fileName:"x.json"},{fileName:"../test"},{fileName:"CON"},{outputDir:"../x"}])
    await assert.rejects(target(args),{code:"OUTPUT_PATH_INVALID"});
  await assert.rejects(target({outputDir:join(root,"absent")}),{code:"OUTPUT_DIRECTORY_INVALID"});
  assert.deepEqual(readdirSync(root),[]);
  assert.deepEqual(confirms,[]);
});

test("independent processes race on the same names without overwriting or nesting",async t=>{
  const {root}=fixture(t);
  const {execFile}=await import("node:child_process");
  const {promisify}=await import("node:util");
  const run=promisify(execFile);
  const script=[
    'import {writeFileSync} from "node:fs";',
    'import {join} from "node:path";',
    'import {stageOutput} from '+JSON.stringify(new URL("../file-access/output.mjs",import.meta.url).href)+';',
    'import {inspectPath} from '+JSON.stringify(new URL("../file-access/path.mjs",import.meta.url).href)+';',
    'const target={dir:inspectPath(process.argv[1],true),check(){},remember(){}};',
    'for(const batch of [false,true]) {',
    'const tx=stageOutput(target);',
    'try {writeFileSync(join(tx.stage,"a.svg"),process.argv[2]);tx.publish(batch?"batch":"a.svg",batch)}',
    'finally{tx.dispose()} }'
  ].join("\n");
  const names=["A","B","C","D"];
  await Promise.all(names.map(n=>run(process.execPath,["--input-type=module","-e",script,root,n])));
  const suffixes=[""," (1)"," (2)"," (3)"];
  assert.equal(readdirSync(root).length,8);
  for (const batch of [false,true]) {
    const texts=suffixes.map(s=>readFileSync(batch?join(root,"batch"+s,"a.svg"):join(root,"a"+s+".svg"),"utf8"));
    assert.deepEqual(texts.sort(),names);
  }
});
