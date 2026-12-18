import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { limits } from "../charts.mjs";
import { localPath, inspectPath, stamp } from "./path.mjs";
import { FileError, fail } from "./errors.mjs";

export const refreshSource = Symbol("refresh");
export const fileSource = z.union([
  z.string().min(1).max(32767),
  z.strictObject({pick:z.literal(true),format:z.enum(["xlsx","csv","tsv","json"]).optional(),key:z.string().min(1).max(80).optional()}),
  z.strictObject({fileRef:z.string().min(1).max(64)})
]);
export const digest = bytes => createHash("sha256").update(bytes).digest("hex");

export function validateDrawing(bytes,spec) {
  try {
    const data=JSON.parse(new TextDecoder("utf8",{fatal:true}).decode(bytes), (k,v)=>{
      if (["__proto__","constructor","prototype"].includes(k)) throw Error();
      return v;
    });
    const rows=data.originalData?.mainDataArr;
    const object=x=>x && typeof x==="object" && !Array.isArray(x);
    if (data.plotType===spec.chartType && object(data.figureData?.[spec.requiredGroup]) &&
        object(data.styleData) && Array.isArray(rows) &&
        rows.length===spec.tables.reduce((n,t)=>n+t.minCount,0) &&
        rows.every(r=>r.type==="tsvStr" && typeof r.fileData==="string" && r.fileData.trim())) return;
  } catch {}
  fail("DRAWING_FILE_INVALID");
}

async function readBytes(before) {
  let fd;
  try {
    fd=await open(before.path,constants.O_RDONLY | (constants.O_NOFOLLOW??0) | (constants.O_NONBLOCK??0));
    async function verify() {
      const st=await fd.stat({bigint:true});
      if (!st.isFile() || stamp(st)!==before.stamp) fail("FILE_CHANGED");
    }
    await verify();
    const bytes=Buffer.alloc(before.size+1);
    let offset=0;
    while (offset<bytes.length) {
      const {bytesRead}=await fd.read(bytes,offset,bytes.length-offset);
      if (!bytesRead) break;
      offset+=bytesRead;
    }
    await verify();
    if (offset!==before.size || inspectPath(before.path).stamp!==before.stamp) fail("FILE_CHANGED");
    return bytes.subarray(0,offset);
  } catch (e) {
    if (e instanceof FileError) throw e;
    fail("FILE_ACCESS_DENIED");
  } finally { await fd?.close().catch(()=>{}); }
}

// Per-command cache. Only successful requests register persistent metadata.
export function fileReader(access, drawingSpec) {
  const selected=new Map(), cache=new Map();
  const formats=drawingSpec ? ["json"] : ["xlsx","csv","tsv"];
  return async (source, remaining)=>{
    access.check();
    const reference=source.fileRef && access.refs.get(source.fileRef);
    const refresh=source[refreshSource];
    let file=refresh?.path ?? reference?.path ?? source;
    if (source.pick) {
      if (source.format && !formats.includes(source.format)) fail("FILE_TYPE_UNSUPPORTED");
      file=(source.key && selected.get(source.key)) || await access.pick(source.format?[source.format]:formats);
      if (source.key) selected.set(source.key,file);
    }
    file=localPath(file);
    const format=path.extname(file).slice(1).toLowerCase();
    if (!formats.includes(format) || (source.format && format!==source.format)) fail("FILE_TYPE_UNSUPPORTED");
    const known=access.refs.find(file);
    if (path.basename(file).length>255 || /[\\/]$/.test(typeof source==="string" ? source : "")) fail("FILE_PATH_INVALID");
    const parent=inspectPath(path.dirname(file),true).identity;
    if (refresh && (parent!==refresh.parent || file!==refresh.path)) fail("FILE_CHANGED");
    if (!refresh?.picked && !source.pick && !reference?.picked && !(drawingSpec && known?.revision!==undefined))
      await access.withinRoots(file);
    if (!cache.has(file)) {
      let before;
      try { before=inspectPath(file); }
      catch(e) {
        if (reference && e.code==="FILE_NOT_FOUND") fail("FILE_CHANGED");
        throw e;
      }
      if (reference && before.stamp!==reference.stamp) fail("FILE_CHANGED");
      if (!before.size) fail(drawingSpec?"DRAWING_FILE_INVALID":"FILE_TYPE_UNSUPPORTED");
      if (before.size>Math.min(limits.bytes,remaining)) fail("TABLE_LIMIT_EXCEEDED");
      if (drawingSpec && !source.pick && before.stamp!==known?.stamp) {
        if (known?.revision!==undefined) await access.withinRoots(file);
        await access.confirmJSON(before.path);
      }
      access.check();
      const bytes=await readBytes(before);
      access.check();
      const hash=digest(bytes);
      if (drawingSpec) {
        if (before.stamp===known?.stamp && known.hash!==hash && !source.pick) fail("FILE_CHANGED");
        validateDrawing(bytes,drawingSpec);
      } else if (format==="xlsx" ? (
        !bytes.subarray(0,4).equals(Buffer.from([80,75,3,4])) || !bytes.includes("[Content_Types].xml") ||
        !bytes.includes("xl/workbook.xml") || bytes.includes("xl/vbaProject.bin")) :
        !isUtf8(bytes) || bytes.includes(0) || bytes.subarray(0,4).toString()==="PK\u0003\u0004") {
        fail("FILE_TYPE_UNSUPPORTED");
      }
      if (parent!==inspectPath(path.dirname(file),true).identity) fail("FILE_CHANGED");
      cache.set(file,{...before,parent,bytes,hash,picked:!!(source.pick||reference?.picked||refresh?.picked),chartType:drawingSpec?.chartType});
    }
    const entry=cache.get(file);
    if (reference && (reference.stamp!==entry.stamp || reference.hash!==entry.hash)) fail("FILE_CHANGED");
    return entry;
  };
}
