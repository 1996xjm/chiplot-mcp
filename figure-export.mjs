import { createHash } from "node:crypto";
import { closeSync, openSync, writeFileSync } from "node:fs";
import path from "node:path";
import { destinationInput, stageOutput, safeBase, storage } from "./file-access/output.mjs";
import { z } from "zod";
import profiles from "./contracts/exports/profiles.json" with {type:"json"};
import { chartSpec } from "./charts.mjs";

const mime = {svg:"image/svg+xml", png:"image/png", transparent_png:"image/png", jpg:"image/jpeg"};
const dpi = [96,150,300,600], scale = [1,2,3,4];
const maxFile = 64 * 1024 * 1024;
export const exportCodes = ["EXPORT_FORMAT_UNSUPPORTED","EXPORT_RESOLUTION_INVALID","EXPORT_SIZE_EXCEEDED",
  "EXPORT_RESOURCE_UNAVAILABLE","EXPORT_OUTPUT_UNAVAILABLE","EXPORT_TRANSFER_FAILED","EXPORT_TIMEOUT","EXPORT_FAILED"];
export const capability = z.object({version:z.literal(1),formats:z.array(z.string().max(32)).max(16)}).optional().catch(undefined);
export const exportInput = {
  ...destinationInput,
  outputs:z.array(z.strictObject({
    format:z.enum(Object.keys(mime)), dpi:z.literal(dpi).optional(), scale:z.literal(scale).optional()
  })).min(1).max(8)
};
export class ExportError extends Error {
  constructor(code,message) { super(message); this.code=code; }
}
function invalid() {
  throw new ExportError("EXPORT_TRANSFER_FAILED","Invalid or incomplete image transfer.");
}

export function availableFormats(state) {
  if (!state.figureExport || !state.chartType) return [];
  const spec = chartSpec(state.chartType).export;
  return profiles[spec?.profile]?.filter(f => spec.verified.includes(f) && state.figureExport.formats.includes(f)) ?? [];
}

const header = z.object({
  format:z.enum(Object.keys(mime)), mime:z.string(), bytes:z.int().positive().max(maxFile),
  sha256:z.string().regex(/^[a-f0-9]{64}$/), width:z.number().positive(), height:z.number().positive(),
  dpi:z.literal(dpi).optional(), scale:z.literal(scale).optional()
});

function checkSignature({format,width,height}, bytes) {
  if (format === "svg") {
    if (!/^<svg[\s>]/.test(bytes.toString("utf8",0,16))) invalid();
  } else if (format === "jpg") {
    if (bytes.length < 4 || bytes.readUIntBE(0,3) !== 0xffd8ff) invalid();
  } else if (bytes.length < 24 || bytes.toString("hex",0,8) !== "89504e470d0a1a0a" ||
      bytes.toString("ascii",12,16) !== "IHDR" || bytes.readUInt32BE(16)!==width || bytes.readUInt32BE(20)!==height) invalid();
}

// A single private staging directory. No filesystem names come from the web page.
// Each acknowledged frame is already written. Never buffer a whole batch in Node.
export function validateExport({fileName,outputs},state) {
  const formats=availableFormats(state);
  if (!formats.length) throw new ExportError("UNSUPPORTED_CAPABILITY","Refresh the supported native editor to export files.");
  if (fileName!==undefined) safeBase(fileName);
  for (const o of outputs) {
    if (!formats.includes(o.format)) throw new ExportError("EXPORT_FORMAT_UNSUPPORTED","Unsupported local image format.");
    if ((o.scale && o.dpi) || (o.format==="svg" && (o.dpi || o.scale)))
      throw new ExportError("EXPORT_RESOLUTION_INVALID","Specify either DPI or scale for raster images only.");
  }
}

export function createBatch(destination, args, state) {
  validateExport(args,state);
  const {fileName,outputs,baseRevision}=args;
  const folder=(fileName ?? chartSpec(state.chartType).filePrefix)+"-v"+baseRevision;
  const base=fileName ?? folder;
  const transaction=stageOutput(destination);
  const dir=transaction.stage;
  let active,total=0,committed=false;
  const files=[];
  return {
    begin(raw) {
      const index=files.length;
      if (active || raw.index!==index || !outputs[index]) invalid();
      const parsed=header.safeParse(raw);
      if (!parsed.success) invalid();
      const info=parsed.data, target=outputs[index];
      const {format,width,height,scale,dpi,bytes}=info;
      if (target.format!==format || info.mime!==mime[format] || (target.scale && scale!==target.scale) ||
          (target.dpi && dpi!==target.dpi) || (format==="svg" ? (scale || dpi) :
            (!!scale===!!dpi || !Number.isInteger(width) || !Number.isInteger(height) ||
             width>16384 || height>16384 || width*height>64_000_000))) invalid();
      if ((total+=bytes)>2*maxFile) throw new ExportError("EXPORT_SIZE_EXCEEDED","Batch exceeds 128 MiB.");
      const suffix=(format==="transparent_png"?"-transparent":"")+(dpi?"-"+dpi+"dpi":scale?"-"+scale+"x":"");
      const ext=format==="transparent_png"?"png":format;
      let name=destination.exact ?? base+suffix+"."+ext;
      for (let n=1;files.some(f=>f.path===name);n++) name=base+suffix+" ("+n+")."+ext;
      transaction.verify();
      const fd=storage(()=>openSync(path.join(dir,name),"wx",0o600));
      active={fd,name,info,seq:0,offset:0,hash:createHash("sha256")};
      return index+":begin";
    },
    chunk(id,frame) {
      if (!active || frame.length<=41 || frame.length>256*1024 || frame.toString("utf8",0,36)!==id ||
          frame[36]!==files.length || frame.readUInt32BE(37)!==active.seq) invalid();
      const key=files.length+":"+active.seq++;
      const bytes=frame.subarray(41);
      if (!active.offset) checkSignature(active.info,bytes);
      active.offset+=bytes.length;
      if (active.offset>active.info.bytes) invalid();
      storage(()=>writeFileSync(active.fd,bytes));
      active.hash.update(bytes);
      if (active.offset===active.info.bytes) {
        const {sha256,mime,...info}=active.info;
        if (active.hash.digest("hex")!==sha256) invalid();
        storage(()=>closeSync(active.fd));
        files.push({...info,path:active.name});
        active=undefined;
      }
      return key;
    },
    get betweenFiles() { return !active; },
    get complete() { return !active && files.length===outputs.length; },
    commit() {
      if (committed || !this.complete) invalid();
      const batch=files.length>1;
      const target=transaction.publish(batch?folder:files[0].path,batch);
      committed=true;
      return files.map(f=>({...f,path:batch?path.join(target,f.path):target}));
    },
    dispose() {
      if (active) { try { closeSync(active.fd); } catch {} active=undefined; }
      transaction.dispose();
    }
  };
}
