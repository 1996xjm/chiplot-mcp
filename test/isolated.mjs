// Test-only process bootstrap. Never send automated exports to the user's Downloads.
import {pathToFileURL} from "node:url";
if (process.env.CHIPLOT_COUNT_READS) {
  const {default:fs}=await import("node:fs/promises");
  const {syncBuiltinESMExports}=await import("node:module");
  const original=fs.open;
  fs.open=async (name,...args)=>{
    const fd=await original(name,...args);
    if (String(name).endsWith(".xlsx")) await fs.appendFile(process.env.CHIPLOT_FIXTURE+"/reads","1");
    return fd;
  };
  syncBuiltinESMExports();
}
const entry=pathToFileURL(process.env.CHIPLOT_TEST_SERVER);
if (process.env.CHIPLOT_TIMING) await import("./measureExport.mjs");
const {locations,downloads}=await import(new URL("file-access/downloads.mjs",entry));
locations.downloads=()=>downloads(()=>process.env.CHIPLOT_FIXTURE || "/__chiplot_absent_downloads__");
if(process.env.CHIPLOT_INTERNAL_FIXTURE){
  // Replay pre-0.4.11 protocol fixtures against the internal validators, with
  // raw v3 IDs. Public SDK and delivery benchmarks always run server.mjs.
  const {start}=await import(new URL("bridge.mjs",entry));
  await start({prepare:(_name,args)=>({args}),respond:(_n,_i,_c,res)=>res,
    error:(error,args,current)=>({code:error.code??"VALIDATION_ERROR",candidates:error.candidates,
      ...(current.connected&&args.connectionId===current.connectionId&&{connectionId:args.connectionId,revision:current.revision,baseRevision:args.baseRevision,versions:current.versions,chartType:current.chartType,...(current.sharePreview&&{...error.dataInfo,issues:error.issues})})})})
}else await import(entry);
