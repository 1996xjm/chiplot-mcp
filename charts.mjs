import { z } from "zod";
import snapshot from "./contracts/controls/snapshot.json" with {type:"json"};
import { chartPrompts, sharedControlPrompts, parameterPrompts } from "./prompts.mjs";
import limits from "./contracts/limits.json" with { type: "json" };
export { limits };
import registered from "./registry/charts.mjs";
import names from "./registry/names.json" with {type:"json"};

import categoryColorBlock from "./contracts/layers/categoryColorBlock.json" with { type: "json" };

export const layerSpecs = [categoryColorBlock];
export const chartSpecs = registered.map(c=>({...c,aliases:[c.page.slice(1,-5),...c.aliases,...names[c.chartType]??[]]}));
export const chartType = z.string().trim().min(1).max(100).describe(parameterPrompts.chartType);
export const registeredType = z.enum(chartSpecs.map(s => s.chartType));
const brief = s => ({chartType:s.chartType,name:s.nameZh,summary:s.summary});
export const charts = chartSpecs.map(brief);
const normalize = s => s.trim().toLowerCase().replace(/\s+/gu," ");
const size = o => Buffer.byteLength(JSON.stringify(o));

export function createDirectory(specs) {
  const entries = specs.map(s => ({
    spec:s, id:normalize(s.chartType), names:[s.name,s.nameZh].map(normalize),
    aliases:s.aliases.map(normalize), summary:normalize(s.summary)
  }));
  return {
    resolve(input) {
      const q = normalize(input);
      for (const match of [e=>e.id===q,e=>e.names.includes(q),e=>e.aliases.includes(q)]) {
        const found = entries.filter(match);
        if (found.length===1) return found[0].spec.chartType;
        if (found.length>1) throw new ChartError("CHART_AMBIGUOUS","Choose an exact chart ID.",found.slice(0,5).map(e=>brief(e.spec)));
      }
      throw new ChartError("CHART_NOT_FOUND","Unknown chart. Search list_chart_types.");
    },
    list({search="",category,offset=0,limit=20}={}) {
      const q = normalize(search);
      const ranked = [];
      for (const {spec,id,names,aliases,summary} of entries) {
        if (category && spec.category!==category) continue;
        const terms = [id,...names,...aliases,summary];
        const rank = !q || q===id || names.includes(q) ? 0 : aliases.includes(q) ? 1 :
          terms.some(t=>t.startsWith(q)) ? 2 : terms.some(t=>t.includes(q)) ? 3 : -1;
        if (rank>=0) ranked.push({rank,spec});
      }
      const page = {charts:[], total:ranked.length};
      for (const {spec} of ranked.sort((a,b)=>a.rank-b.rank).slice(offset,offset+limit)) {
        page.charts.push(brief(spec));
        if (size({...page,nextOffset:ranked.length})>4096) {
          page.charts.pop();
          if (!page.charts.length) throw new Error("Oversized chart entry.");
          break;
        }
      }
      const next = offset+page.charts.length;
      if (next<page.total) page.nextOffset=next;
      return page;
    }
  };
}
export class ChartError extends Error {
  constructor(code,message,candidates) { super(message); this.code=code; this.candidates=candidates; }
}
export const directoryIndex=createDirectory(chartSpecs);

export function quickGuide(spec, allowLayers=true) {
  const guide = {
    chartType:spec.chartType,
    tables:spec.tables.map(t=>({role:t.role,required:t.requiredColumns,maxRows:t.maxRows,
      ...(t.minCount!==1||t.maxCount!==1?{count:[t.minCount,t.maxCount]}:{}),
      ...(t.optionalColumns.length?{optional:t.optionalColumns}:{}),
      ...(t.unique?.length?{unique:t.unique}:{}),...(t.finiteNumber?.length?{finite:t.finiteNumber}:{})})),
    ...(spec.relations.length && {relations:spec.relations.map(r=>r.type==="foreignKey"?r.from.join(".")+" → "+r.to.join("."):r)})
  };
  // Reserve the truncation flag before appending any optional information.
  const fits = () => size({...guide,hasMore:true})<=2048;
  if (!fits()) {
    const roles = spec.tables.map(t=>t.role);
    const minimal={chartType:spec.chartType,roles,requiresDescription:true,hasMore:true};
    while (roles.length && size(minimal)>2048) roles.pop();
    return minimal;
  }
  function add(obj,key,value) {
    obj[key]=value;
    if (fits()) return true;
    delete obj[key];
    guide.hasMore=true;
    return false;
  }
  function controls(owner,key,max) {
    const items=Object.entries(snapshot[key]??{});
    if (!items.length) return;
    const fields={};
    if (!add(owner,owner===guide?"commonControls":"controls",fields)) return;
    if (items.length>max) guide.hasMore=true;
    for (const [name,{path,type,options,enabledBy,unit,min,max:upper}] of items.slice(0,max)) {
      const item={path,type,options,enabledBy,unit,min,max:upper};
      if (!add(fields,name,item)) break;
    }
  }
  if (allowLayers && spec.layers?.length) {
    guide.layers=[];
    for (const {type,target,key,followOrientation} of spec.layers) {
      const rule=layerSpecs.find(s=>s.type===type);
      guide.layers.push({type,target,key:key.at(-1),partial:rule.relation.allowPartial,followOrientation});
      if (!fits()) { guide.layers.pop(); guide.hasMore=true; break; }
    }
  }
  add(guide,"units",sharedControlPrompts.units);
  for (const layer of guide.layers??[]) controls(layer,layer.type,6);
  controls(guide,spec.chartType,12);
  return guide;
}

export function chartSpec(type) {
  const chart = chartSpecs.find(item => item.chartType === type);
  if (!chart) throw new Error("Unsupported chart type.");
  return chart;
}

export function chartDescription(type, allowLayers = true) {
  const { input, layerGuide, layerExample, ...guide } = chartPrompts[type];
  const { layers, layerTable, ...spec } = chartSpec(type);
  return { ...spec, draw: "draw_chart",
    ...(allowLayers && layers && { layers, layerTable, layerGuide, layerExample,
      layerTypes: layerSpecs.filter(layer => layers.some(binding => binding.type === layer.type)) }),
    limits,
    input: { formats: ["xlsx", "csv", "tsv"], ...input }, ...guide };
}

export function chartUrl(origin, type = charts[0].chartType) {
  return origin + chartSpec(type).page;
}

const count = z.number().int().nonnegative();
export const preparationSummary = z.object({
  rows: count, dropped: count, bars: count.optional(), duplicates: z.enum(["sum", "mean"]).optional(),
  nodes: count.optional(), edges: count.optional(), added: count.optional(), generatedIds: count.optional()
});
