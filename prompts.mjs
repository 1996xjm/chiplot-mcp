export const globalInstructions = `Reuse the current editor and latest structuredContent.base. Never guess versions or replay uncertain edits. Recheck after reconnect. Preserve other charts. For clear charts open_canvas directly. Search unknown charts first.
Codex: in one functions.exec pass the private embedded URL to mcp__codex_app__open_in_codex {target:{type:"browser",url},placement:"right"}. Never expose it. No redirect servers. Then get_canvas(waitMs=5000,detail="standard").
Draw clear inputs directly using local paths, fileRef or picker. Inspect only if needed. Never scan, copy or upload files. Respect permissions and cancellation.
Batch related edits by ID. Query unknowns together. Trust successful results. Skip routine reads before/after edits and exports. Use relative ops and last for a unique recent property.
Resolve intent yourself. Ask if ambiguous. Use refs or select. Structure via manage_layers. Order/all include hidden objects. Inspect PNG and geometry. Plan layout yourself, respect explicit constraints and preserve unrelated settings. Use step for small edits, mm for geometry and pt for fonts/strokes.
Refresh only on request. Never infer scientific mappings, repair data, delete dependencies or reset constraints without approval.
Include latest permitted PNG inline (structuredContent.previewPath). Omit when sharing is off. Only on request use export_figure or save_json. Return clickable file links.`;

export const sharedControlPrompts = {
  units: "No fixed canvas size. 1 inch = 96 px = 25.4 mm = 72 pt. px = mm * 96 / 25.4, mm = px * 25.4 / 96, px = pt * 96 / 72, pt = px * 72 / 96. Pass units once. Angles, ratios and data unchanged. If requested: 5–8 pt, 6 pt for tick labels and legend items, 7 pt for axis titles and legend titles, strokes 0.5–0.75 pt. User sizes override. PNG resolution is independent."
};
export const toolPrompts = {
 open_canvas:"Open exact chart or reuse. Codex embedded returns private raw URL. Include returned preset in first draw changes.",
 get_canvas:"After launch, reconnect, uncertainty or on request. Reuse base. Standard includes guide, full includes history. Geometry in mm.",
 list_chart_types:"Search charts. inventory includes unavailable pages.",
 describe_chart:"Current guide or full contract.",
 get_controls:"Query unknowns together (1-8 queries, includeTargets). No routine readback.",
 update_controls:"Batch styles by id or path. select all OR 1-based order. Copy from a ref. last requires unique recent control. Place visible legends in mm.",
 inspect_table:"Read headers or preflight chart tables.",
 draw_chart:"Draw tables or drawingFile. Refresh workbook unless scope main. Replace supplied tables. Batch styles.",
 manage_layers:"Structure. Apply/validate with base. Add needs type,target,source.",
 get_preview:"Request PNG.",
 restore_revision:"Restore as new revision.",
 save_json:"Save editable drawing. Deliver returned path directly.",
 export_figure:"Save requested images together. Raster dpi or scale.",
 create_layout:"Return project URL. Open only on request."
};
export const parameterPrompts = {
  chartType:"ID or exact alias: barPlot (柱状图), networkPlot (网络图).",
  target:"embedded for Codex, system for default browser.",
  onConflict:"Default reject. retry_latest once over manual styles only.",
  path:"[tab,group,field]",
  value:"Native value or option label.",
  unit:"CSS px default. Geometry mm, fonts/strokes pt.",
  search:"Path or name.",
  limit:"1–200, default 60.",
  offset:"Default 0. Follow nextOffset.",
  tables:"One source per role: file or data. Map fields to headers via columns.",
  file:"Absolute XLSX/CSV/TSV path, file URI, {fileRef} or {pick:true,key?} (same key picks once).",
  data:"Header-first rows or CSV.",
  drawingFile:"ChiPlot JSON path, URI, picker or fileRef. External files require confirmation.",
  layerKey:"Key header.",
  layerColumns:"Group headers.",
  layerTableName:"Named tables entry.",
  tableId:"Loaded table instead of table.",
  groupColors:"Group to #RRGGBB."
};


export const chartPrompts = {
  barPlot: {
    input: {
      source: "One tables entry with role main. Two columns label and value in order or map both by name.",
      dataExample: [{role: "main", data: [["Label", "Score"], ["Plum", 23], ["Orange", 32]]}]
    },
    controls: "Use get_controls with a tab, group or search string. Set enabledBy paths to true for visibility. File and button actions are excluded.",
    layerGuide: "Use categoryColorBlock on target category for group bands, not to color bars. Vertical bars use X, horizontal bars Y. Orientation edits migrate the layers. Reference the label column by name. One layer per grouping column. Partial annotations leave gaps. Consecutive equal groups merge. Omit automatic margins and offsets unless specified. A category name in colors changes that band's color. To display group names use block/text/switch. Query manage_layers describe with group='Custom color' for actual group colors.",
    layerExample: {type:"categoryColorBlock",target:"category",name:"Treatment",source:{table:"groups",key:"Sample",columns:["Treatment"]},colors:{Control:"#3677C5"}},
    dynamic: "After loading a table, Tick gains min-value and max-value. Bar color gains a color per unique data label. Value-axis breaks are stored on yAxis for either orientation.",
    example: [
      { path: ["xAxis", "Text style", "rotate"], value: 0 },
      { path: ["xAxis", "Text style", "text-anchor"], value: "middle" }
    ]
  },
  networkPlot: {
    input: {
      source: "One nodes table (unique id) and one edges table (source and target refer to node id). Map nonstandard headers with columns. Missing edge id column is generated. Keep identifier case and leading zeros.",
      dataExample: [
        {role: "nodes", data: [["id","label"],["A","Gene A"],["B","Gene B"]]},
        {role: "edges", data: [["source","target"],["A","B"]]}
      ]
    },
    controls: "Use get_controls for node, link and canvas styles. Choose compact dimensions by node count, edge density and labels.",
    dynamic: "Preserve isolated nodes and parallel edges. Only on explicit approval set relations.missingNodes to drop_edges or add_nodes. Added nodes have IDs only.",
    example: [{path:["node","Point style","fill"],value:"#3677C5"}]
  }
};
