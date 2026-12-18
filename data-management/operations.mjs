import { z } from "zod";
import { CanvasError } from "../connection.mjs";
import { handle } from "../controls.mjs";
import { packInput } from "../tables.mjs";
import { policies } from "../layers.mjs";

export const updateFields = {
  mode:z.enum(["draw","refresh","replace","validate_refresh","validate_replace"]).optional(),
  scope:z.enum(["main","source"]).optional(), sourceId:handle.optional(), ...policies
};

export function management(status,spec) {
  const page=status.dataManagement, rule=spec.dataManagement;
  if (status.chartType!==spec.chartType || page?.version!==1 || rule?.version!==1) return;
  return Object.fromEntries(["refresh","replace","layerTables","rebind"].map(k=>[k,!!(rule[k] && page[k])]));
}

export async function updateData({canvas,session,sources,signal,spec,render,metadata},args) {
  const {tables=[],mode,action,operations,validationId,connectionId,baseRevision,...rest}=args;
  const query=["list_tables","describe_table"].includes(action);
  const validate=mode?.startsWith("validate_") || action==="validate";
  const kind=mode?.replace(/^validate_/,"");
  const command={op:"data",chartType:spec.chartType,connectionId:connectionId??canvas.status().connectionId,
    baseRevision:baseRevision??canvas.status().revision,mode:kind,action:validate && action?"apply":action,operations,...rest};
  const check=()=>{
    canvas.check(command);
    const enabled=management(canvas.status(),spec);
    if (!enabled?.[kind??"layerTables"] || operations?.some(op=>op.op==="rebind" && !enabled.rebind))
      throw new CanvasError("UNSUPPORTED_CAPABILITY","Use an updated editor with data management support.");
    if (!query && (!baseRevision || !connectionId)) throw new Error("Use a current drawing and version.");
    if (!canvas.status().sharePreview && (query || validationId))
      throw new CanvasError("DATA_UPDATE_FAILED","Inspect the data locally or enable sharing.");
  };
  check();
  if (validate && (args.validationId || args.onStyleConflict || args.onMissingKeys || operations?.some(op=>op.onDependents)))
    throw new Error("Use approval policies only on the confirmed write.");
  if (kind && (args.layers || args.drawingFile || args.relations ||
    (kind==="replace")!==!!tables.length ||
    (kind==="replace" && (args.scope==="source")!==!!args.sourceId) ||
    (args.scope==="main" && tables.some(t=>t.role!=="main")) ||
    tables.some(t=>t.role==="layer" && !t.targetTableId)))
    throw new Error("Use refresh without inputs, or replace with targeted tables. Workbook replacement requires scope=source and sourceId.");
  if (action && tables.some(t=>t.targetTableId)) throw new Error("Target tables in operations.");
  const access=session.request(signal,check);
  access.stage=sources.stage();
  access.updating=true;
  const entries=[...tables];
  let issue;
  try {
    if (kind==="refresh" || operations?.some(op=>op.op==="refresh_table")) {
      const result=await canvas.run({...command,op:"dataPlan"});
      access.check();
      if (!result.plan?.length) throw new CanvasError("DATA_SOURCE_UNBOUND","Specify the source file.");
      entries.push(...result.plan.map(item=>sources.refresh(item)));
    }
    if (entries.length>16) throw new Error("At most 16 tables.");
    const input=entries.length ? await packInput(access,{...spec,tables:[
      ...spec.tables.map(t=>({...t,minCount:0})),spec.layerTable]}, {tables:entries}) : {};
    access.check();
    Object.assign(command,input.manifest);
    issue=sources.authorize(command,input.bytes,validationId,input.paths);
    if (!query && !validate) return await render(command,input.bytes,input.remember);
    const result=await canvas.run({...command,validate},input.bytes);
    if (!result.sharePreview && query) throw new CanvasError("DATA_UPDATE_FAILED","Sharing is disabled.");
    const info={...metadata(result),...(result.sharePreview?result.dataInfo:{valid:result.dataInfo?.valid})};
    if (Buffer.byteLength(JSON.stringify(info))>4096) throw new Error("Use a smaller table page.");
    return {content:[{type:"text",text:JSON.stringify(info)}],structuredContent:info};
  } catch (error) {
    const current=canvas.status();
    const shared=current.sharePreview && current.connectionId===command.connectionId;
    if (shared) issue?.(error);
    if (!validate || !/^(DATA_|TABLE_(?!LIMIT)|LAYER_)/.test(error.code)) throw error;
    const info={valid:false,code:error.code,...(shared && {...error.dataInfo,issues:error.issues})};
    return {content:[{type:"text",text:JSON.stringify(info)}],structuredContent:info};
  }
}
