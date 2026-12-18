import { parameterPrompts } from "./prompts.mjs";
import { z } from "zod";
import { CanvasError } from "./connection.mjs";
import { layerSpecs, limits } from "./charts.mjs";
import { changes, controlQuery, handle } from "./controls.mjs";
import { mapping, tableInputs } from "./tables.mjs";

const name = z.string().trim().min(1).max(100);
// Resolve against the connected chart so unsupported types return LAYER_UNSUPPORTED.
const kind = name;
const source = z.strictObject({
  table: name.optional().describe(parameterPrompts.layerTableName),
  tableId: handle.optional().describe(parameterPrompts.tableId),
  key: name.describe(parameterPrompts.layerKey),
  columns: z.array(name).min(1).max(limits.columns).describe(parameterPrompts.layerColumns)
});
const style = {
  colors: z.record(z.string().min(1).max(200), z.string().regex(/^#[0-9a-f]{6}$/i)).optional()
    .describe(parameterPrompts.groupColors),
  changes: changes.optional()
};
const definition = { type: kind, target: name, name: name.optional(), source, ...style };
export const drawLayers = z.array(z.strictObject(definition)).min(1).optional()
  ;
const table= name, tableId=handle, key=name, columnMap=mapping.optional();
const onDependents=z.literal("delete_layers").optional();
export const policies={validationId:handle.optional(),onMissingKeys:z.literal("drop_rows").optional(),onStyleConflict:z.literal("reset").optional()};
export const dataOps=["add_table","replace_table","refresh_table","delete_table","rebind"];
const operation = z.discriminatedUnion("op", [
  z.strictObject({op:z.literal("add_table"),table,key}),
  z.strictObject({op:z.literal("replace_table"),tableId,table,key,columnMap}),
  z.strictObject({op:z.literal("refresh_table"),tableId}),
  z.strictObject({op:z.literal("delete_table"),tableId,onDependents}),
  z.strictObject({op:z.literal("rebind"),layerId:handle,source}),
  z.strictObject({ op: z.literal("add"), ...definition }),
  z.strictObject({ op: z.literal("update"), layerId: handle, ...style }),
  z.strictObject({ op: z.literal("rename"), layerId: handle, name }),
  z.strictObject({ op: z.enum(["show","hide","delete"]), layerId: handle })
]);

// Expose one shape, then enforce the original per-operation field sets.
const operationInput = z.strictObject({
  op:z.enum(["add","update","rename","show","hide","delete",...dataOps]),
  table:table.optional(),tableId:tableId.optional(),key:key.optional(),columnMap,onDependents,
  layerId:handle.optional(), type:kind.optional(), target:name.optional(), name:name.optional(),
  source:source.optional(), ...style
}).refine(value=>operation.safeParse(value).success,"Invalid fields for layer operation.");

export function layerInputs(version) {
  return {
    action: z.enum(["list","describe","validate","apply","list_tables","describe_table"]),
    tableId:handle.optional(), columnOffset:z.int().nonnegative().optional(), ...policies,
    connectionId: version.connectionId.optional(),
    baseRevision: version.baseRevision.optional(),
    layerId: handle.optional(),
    layerType: kind.optional(),
    target: name.optional(), ...controlQuery,
    tables: tableInputs.tables,
    operations: z.array(operationInput).min(1).optional()
  };
}

export function requireLayers(status, spec) {
  if (!spec.layers?.length || !status.layerManagement || status.chartType !== spec.chartType)
    throw new CanvasError("LAYER_UNSUPPORTED", "Use a supported, updated native editor. Check describe_chart and refresh the page.");
}

export function checkAction({ action, operations, connectionId, baseRevision, tables, layerId, layerType, target, ...query }) {
  if (["list_tables","describe_table"].includes(action)) {
    if (!!query.tableId!==(action==="describe_table") || operations || tables || layerId || layerType || target ||
      Object.keys(query).some(k=>!["tableId","search","offset","limit","columnOffset"].includes(k))) invalidSource();
    return;
  }
  if (operations?.some(op=>dataOps.includes(op.op))) {
    for (const field of Object.keys(policies)) delete query[field];
  }
  const describe = action === "describe";
  const edit = action === "apply" || action === "validate";
  if (action==="list" && !operations && !tables && !layerId && !layerType && !target &&
      Object.keys(query).every(k=>["search","offset","limit"].includes(k))) return;
  if (edit !== !!operations || edit && (!connectionId || baseRevision === undefined) || !edit && tables ||
      !describe && (layerId || layerType || target || Object.keys(query).length) ||
      describe && (!!layerId === !!layerType || (layerId && target))) {
    throw new Error("Use list, describe with layerId or layerType, or apply/validate with connectionId, baseRevision and operations.");
  }
}

function invalidSource() {
  throw new CanvasError("LAYER_SOURCE_ERROR", "Use a unique table name or one current tableId and select distinct key and value columns.");
}

// Check every reference before reading any file. The browser checks it again
// against the live domain, including edits made during asynchronous parsing.
export function checkLayerSources(spec, operations, tables = [], firstDraw = false) {
  const byName = new Map();
  const used = new Set();
  for (const table of tables) {
    if (table.role === "layer" && (!table.name || table.columns || table.prepare)) invalidSource();
    if (!firstDraw && table.role !== "layer") invalidSource();
    if (table.name) {
      if (byName.has(table.name)) invalidSource();
      byName.set(table.name,table);
    }
  }
  for (const item of operations) {
    if (["add_table","replace_table"].includes(item.op)) {
      if (!byName.has(item.table) || item.columnMap && new Set(Object.values(item.columnMap)).size!==Object.keys(item.columnMap).length) invalidSource();
      used.add(item.table);
      continue;
    }
    if (item.op && !["add","rebind"].includes(item.op)) {
      if (item.op === "update" && !item.changes && !Object.keys(item.colors ?? {}).length)
        throw new CanvasError("LAYER_CONTROL_ERROR", "Specify colors or changes.");
      continue;
    }
    if (item.op!=="rebind" && !spec.layers.some(layer => layer.type === item.type && layer.target === item.target))
      throw new CanvasError("LAYER_UNSUPPORTED", "Unsupported layer type or target.");
    const { table, tableId, key, columns } = item.source;
    const rule = item.op==="rebind" ? {min:1,max:limits.columns} : layerSpecs.find(s => s.type === item.type).input.valueColumns;
    if (!!table === !!tableId || (firstDraw && tableId) || (table && !byName.has(table)) ||
        new Set([key,...columns]).size !== columns.length + 1 || columns.length < rule.min || columns.length > rule.max)
      invalidSource();
    if (table) used.add(table);
  }
  for (const table of tables) if (table.role === "layer" && !used.has(table.name)) invalidSource();
  return { ...spec, tables: [...(firstDraw ? spec.tables : []), spec.layerTable] };
}

export function layerPage(info,layers,{search,offset=0,limit=60}) {
  const matches = layers?.filter(l=>!search || l.name.toLowerCase().includes(search.toLowerCase()))??[];
  const tables=info.tables??[];
  const next=offset+limit;
  return {...info,layers:matches.slice(offset,next),tables:tables.slice(offset,next),
    totalLayers:matches.length,totalTables:tables.length,
    ...(next<Math.max(matches.length,tables.length) && {nextOffset:next})};
}

// Select edited items first, but preserve native order for positional references.
export function layerSummary({sharePreview,layers,layerInfo,priority}) {
  if (!sharePreview || !layers) return {};
  const tables=layerInfo?.tables??[];
  const out={layers:[],...(tables.length && {tables:[]})};
  const flags={totalLayers:layers.length,totalTables:tables.length,hasMoreLayers:false,hasMoreTables:false};
  const order=(items,indices=[])=>[...new Set([...indices,...items.keys()])].filter(i=>items[i]);
  const queue=[
    ...order(layers,priority?.layers).slice(0,8).map(i=>["layers",i,layers[i]]),
    ...order(tables,priority?.tables).slice(0,4).map(i=>["tables",i,tables[i]])
  ];
  const chosen=new Set();
  // Reserve room for at least one source before filling remaining layers.
  const fits=()=>Buffer.byteLength(JSON.stringify({...out,...flags}))<=2048;
  const firstTable=queue.findIndex(([key])=>key==="tables");
  if (firstTable>1) queue.splice(1,0,...queue.splice(firstTable,1));
  for (const [key,i,item] of queue) {
    const entry=key==="tables"?{tableId:item.tableId,columns:item.columns.slice(0,12)}:item;
    out[key].push(entry);
    if (entry.columns) {
      while (entry.columns.length && !fits()) entry.columns.pop();
      if (entry.columns.length<item.columns.length) flags.hasMoreTables=true;
    }
    if (!fits()) out[key].pop();
    else chosen.add(item);
  }
  out.layers=layers.filter(item=>chosen.has(item));
  flags.hasMoreLayers=out.layers.length<layers.length;
  flags.hasMoreTables ||= (out.tables?.length??0)<tables.length;
  if (flags.hasMoreLayers || flags.hasMoreTables) Object.assign(out,flags);
  return out;
}
