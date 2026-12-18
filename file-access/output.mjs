import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { locations } from "./downloads.mjs";
import { fail, FileError } from "./errors.mjs";
import { inspectPath, identity, localPath, powershell, reserved } from "./path.mjs";

export const destinationInput = {
  fileName:z.string().optional().describe("Base name without path or extension."),
  outputDir:z.string().optional().describe("Existing absolute directory. Default Downloads/ChiPlot."),
  outputPath:z.string().optional().describe("Single full path with extension, alone.")
};

export function safeBase(base) {
  if (typeof base!=="string" || !/^[\p{L}\p{N}_-][\p{L}\p{N}\p{M} _().-]*$/u.test(base) ||
      /[. ]$|\.\.|\.(?:svg|png|jpe?g|json)$/i.test(base) || reserved.test(base) || Buffer.byteLength(base)>160)
    fail("OUTPUT_PATH_INVALID");
  return base;
}

function destinationPath(value) {
  try {
    if (!path.isAbsolute(value)) fail("OUTPUT_PATH_INVALID");
    return localPath(value);
  } catch { fail("OUTPUT_PATH_INVALID"); }
}

export async function destination(access,{outputDir,outputPath,fileName,outputs}) {
  access.check();
  if (fileName!==undefined) safeBase(fileName);
  let exact;
  if (outputPath!==undefined) {
    if (outputDir!==undefined || fileName!==undefined || (outputs && outputs.length!==1) || /[\\/]$/.test(outputPath))
      fail("OUTPUT_PATH_INVALID");
    const full=destinationPath(outputPath);
    exact=path.basename(full);
    const ext=path.extname(exact);
    const format=outputs?.[0].format ?? "json";
    if (ext.toLowerCase()!=="."+(format==="transparent_png"?"png":format)) fail("OUTPUT_PATH_INVALID");
    safeBase(path.basename(exact,ext));
    outputDir=path.dirname(full);
  }
  let defaultLocation;
  try { defaultLocation=locations.downloads(); }
  catch (e) { if (outputDir===undefined) throw e; }
  const root=outputDir===undefined ? defaultLocation.target : destinationPath(outputDir);
  const standard=root===defaultLocation?.target;
  if (standard) {
    verifyDirectory(defaultLocation);
    try { mkdirSync(root,{mode:0o700}); }
    catch(e) { if (e.code!=="EEXIST") fail("OUTPUT_LOCATION_UNAVAILABLE"); }
  }
  const dir=inspectPath(root,true);
  try { accessSync(dir.path,constants.W_OK); } catch { fail("OUTPUT_DIRECTORY_INVALID"); }
  if (!standard) await access.confirmDirectory(dir);
  access.check();
  verifyDirectory(dir);
  return {dir,exact,check:access.check,remember:()=>{if (!standard) access.rememberDirectory(dir);}};
}

export function storage(fn) {
  try { return fn(); }
  catch(e) {
    if (e instanceof FileError) throw e;
    fail("OUTPUT_WRITE_FAILED");
  }
}

function verifyDirectory(dir) {
  if (inspectPath(dir.path,true).identity!==dir.identity) fail("OUTPUT_DIRECTORY_INVALID");
}

// Node rename() replaces an existing empty directory on Unix. Use the platform's
// no-replace primitive. Never use an ordinary rename after an existence check.
function moveExclusive(from,to) {
  const opts={timeout:10000,encoding:"utf8",windowsHide:true,stdio:["ignore","pipe","ignore"]};
  if (process.platform==="darwin") {
    const script='ObjC.bindFunction("renamex_np",["int",["char *","char *","unsigned int"]]);function run(a){return $.renamex_np(a[0],a[1],4)}';
    return execFileSync("/usr/bin/osascript",["-l","JavaScript","-e",script,from,to],opts).trim()==="0";
  }
  if (process.platform==="win32") {
    const script="try{[IO.Directory]::Move($env:CHIPLOT_SRC,$env:CHIPLOT_DST);'ok'}catch{'failed'}";
    return execFileSync(powershell,["-NoProfile","-NonInteractive","-Command",script],{
      ...opts,env:{...process.env,CHIPLOT_SRC:from,CHIPLOT_DST:to}
    }).trim()==="ok";
  }
  execFileSync("/usr/bin/mv",["-nT","--",from,to],opts);
  return !existsSync(from);
}

export function stageOutput({dir,check,remember}) {
  check();
  verifyDirectory(dir);
  const stage=storage(()=>mkdtempSync(path.join(dir.path,".chiplot-stage-")));
  const key=storage(()=>identity(lstatSync(stage,{bigint:true})));
  let moved=false;
  function verify() {
    verifyDirectory(dir);
    if (moved || identity(lstatSync(stage,{bigint:true}))!==key) fail("OUTPUT_WRITE_FAILED");
  }
  return {
    stage,
    verify:()=>storage(verify),
    publish(name,batch=false) {
      const extension=batch?"":path.extname(name);
      const stem=path.basename(name,extension);
      for (let i=0;i<10000;i++) {
        const target=path.join(dir.path,stem+(i?" ("+i+")":"")+extension);
        if (existsSync(target)) continue;
        storage(verify);
        check();
        const ok=storage(()=>{
          if (batch) {
            moved=moveExclusive(stage,target);
            if (!moved && !existsSync(target)) fail("OUTPUT_WRITE_FAILED");
            return moved;
          }
          try { linkSync(path.join(stage,name),target); return true; }
          catch(e) { if (e.code!=="EEXIST") throw e; return false; }
        });
        if (ok) { remember(); return target; }
      }
      fail("OUTPUT_WRITE_FAILED");
    },
    dispose() {
      if (moved) return;
      try {
        verify();
        rmSync(stage,{recursive:true,force:true});
      } catch { /* Never follow a replaced staging or parent directory. */ }
    }
  };
}
