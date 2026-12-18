import { FileError } from "./file-access/errors.mjs";
import { capability, exportCodes, ExportError } from "./figure-export.mjs";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import { z } from "zod";
import { registeredType, preparationSummary, limits } from "./charts.mjs";
import { controlResult } from "./controls.mjs";

const revision = z.number().int().nonnegative();
const count = z.number().int().nonnegative();
const issues = z.array(z.object({
  type: z.enum(["MISSING_REFERENCE","DUPLICATE_KEY","EMPTY_KEY","INVALID_NUMBER","INVALID_COLUMNS","INVALID_ROLE","LIMIT","INVALID_TABLE","REPAIR_FAILED"]),
  role: z.string().max(100), column: z.string().max(100).optional(),
  count, rows: z.array(count).max(20)
})).max(32);
const report = z.object({
  valid: z.boolean(), issues,
  tables: z.array(z.object({role:z.string().max(100), columns:z.array(z.string().max(100)).max(limits.columns), rows:count})).max(limits.tables),
  relations: z.object({ checked:count, missing:count }),
  summary: preparationSummary.optional()
});
const layerBinding = z.object({
  type: z.string().max(100), target: z.string().max(100), axis: z.enum(["x","y"]).optional()
});
const layerList = z.array(layerBinding.extend({
  layerId: z.uuid(), name: z.string().max(200), visible: z.boolean(), categoryCount: count
}));
const dataCodes = [
  "DATA_SOURCE_UNBOUND","DATA_SOURCE_EXPIRED","DATA_SOURCE_AMBIGUOUS","DATA_TABLE_NOT_FOUND","DATA_TABLE_IN_USE",
  "DATA_SCHEMA_CHANGED","DATA_RELATION_CONFLICT","DATA_STYLE_CONFLICT","DATA_REBIND_FAILED","DATA_VALIDATION_EXPIRED","DATA_UPDATE_FAILED","DATA_ROLLBACK_FAILED",
  "LAYER_UNSUPPORTED", "LAYER_NOT_FOUND", "LAYER_SOURCE_ERROR", "LAYER_RELATION_ERROR",
  "LAYER_CONTROL_ERROR", "LAYER_LAYOUT_ERROR", "TABLE_ROLE_ERROR", "TABLE_SCHEMA_ERROR",
  "TABLE_KEY_ERROR", "TABLE_RELATION_ERROR", "TABLE_LIMIT_EXCEEDED", "TABLE_REPAIR_ERROR"
];
const layerInfo = z.object({
  code: z.enum(dataCodes).optional(),
  supported: z.array(layerBinding.extend({ multiple: z.boolean() })).optional(),
  tables: z.array(z.object({ tableId: z.uuid(), columns: z.array(z.string().max(100)).max(limits.columns) })).optional(),
  valid: z.boolean().optional(), issues: issues.optional(),
  type: z.string().max(100).optional(), target: z.string().max(100).optional()
});
const browserCode = z.enum([...exportCodes, ...dataCodes, "REVISION_CONFLICT", "REVISION_EXPIRED", "CANVAS_BUSY",
  "UNEXPECTED_SIDE_EFFECT","VALIDATION_ERROR", "UNSUPPORTED_CAPABILITY"]);
export class CanvasError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const fields=z.array(z.string().max(200)).max(512);
const dataInfo=z.object({
  changed:z.boolean().optional(),valid:z.boolean().optional(),tableId:z.uuid().optional(),
  affected:z.array(z.object({layerId:z.uuid(),name:z.string().max(200)})).max(20).optional(),
  inputName:z.string().max(100).optional(),affectedLayers:count.optional(),affectedTables:count.optional(),columns:fields.optional(),
  constraints:fields.optional(),sourceIds:z.array(z.uuid()).max(64).optional(),
  dataChanges:z.object({updatedTables:count,affectedLayers:count,addedRows:count,modifiedRows:count,removedRows:count,
    reordered:z.boolean(),preservedStyles:z.boolean()}).optional(),
  tables:z.array(z.object({tableId:z.uuid(),role:z.string(),name:z.string(),rows:count,columns:fields,
    sourceId:z.uuid().optional(),refreshable:z.boolean(),sheet:z.string().optional(),key:z.string(),
    dependentLayers:count,columnCount:count,unused:fields.optional(),nextColumnOffset:count.optional(),nextDependencyOffset:count.optional(),
    dependencies:z.array(z.object({layerId:z.uuid(),name:z.string(),columns:fields})).optional()})).optional(),
  total:count.optional(),nextOffset:count.optional()
}).optional();
const pairs=z.array(z.tuple([z.uuid(),z.uuid()])).max(2500);
import {measurement} from './geometry/queries.mjs'
const status = z.object({
  geometry:measurement.optional(),
  operations:z.array(z.object({id:z.uuid(),base:revision,revision,status:z.enum(['committed','unchanged','failed'])})).max(12).optional(),
  history:z.array(z.object({revision,origin:z.string().max(40),changed:z.array(z.string().max(610)).max(32),tokens:z.array(z.uuid()).max(32)})).max(12).optional(),
  webVersion:z.string().max(32).optional(),registryVersion:z.string().max(64).optional(),
  semanticControls:count.optional(),stableReferences:count.optional(),relativeChanges:count.optional(),
  compactResults:count.optional(),compoundEdit:count.optional(),
  objectRegistry:count.optional(),structuredTargets:count.optional(),agentManagedLayout:count.optional(),graphicGeometry:count.optional(),geometryIssues:count.optional(),historySummary:count.optional(),operationStatus:count.optional(),precisePlacement:count.optional(),objectDelta:count.optional(),batchControlQuery:count.optional(),
  objectRefs:z.object({layers:pairs,tables:pairs,
    details:z.array(z.object({kind:z.string().max(100),name:z.string().max(200),visible:z.boolean(),legend:z.boolean()})).max(2500).optional(),
    tableDetails:z.array(z.object({role:z.string(),name:z.string().max(150),sourceId:z.uuid().optional(),refreshable:z.boolean()})).max(2500).optional()
  }).optional(),
  dataManagement:z.object({version:z.literal(1),refresh:z.boolean(),replace:z.boolean(),layerTables:z.boolean(),rebind:z.boolean(),sources:count.optional()}).optional(),
  figureExport: capability,
  workbookSummary:z.boolean().optional(), layerTableSummary:z.boolean().optional(), compactControls:z.boolean().optional(),
  layerManagement: z.boolean().optional(),
  retryLatest: z.boolean().optional(),
  revision,
  versions: z.array(revision).max(12),
  sharePreview: z.boolean(),
  chartType: registeredType.optional()
});
const reply = z.discriminatedUnion("type", [
  status.extend({ type: z.literal("pair"), protocol: z.literal(3), token: z.string().length(48) }),
  status.extend({ type: z.literal("launch"), protocol: z.literal(3), token: z.string().length(48), marker: z.string().length(48) }),
  status.extend({ type: z.literal("state") }),
  z.object({ type: z.literal("disconnect") }),
  z.object({ type: z.literal("error"), id: z.uuid(), message: z.string().max(300),
    dataInfo, issues: issues.optional(), code: browserCode.optional(), status: status.optional() }),
  status.extend({
    type: z.literal("done"), id: z.uuid(), dataInfo,
    plan:z.array(z.object({role:z.string(),targetTableId:z.uuid(),sourceId:z.uuid()})).max(16).optional(),
    layoutId: z.uuid().optional(),
    // A legacy drawing can contain non-standard values. Discard an invalid
    // catalog rather than exposing it or dropping an otherwise valid pairing.
    layers: layerList.optional(),
    layerInfo: layerInfo.optional(),
    priority: z.object({layers:z.array(count),tables:z.array(count)}).optional(),
    catalog: controlResult.optional().catch(undefined),
    summary: preparationSummary.optional(),
    reused:z.boolean().optional(),
    applied:z.array(z.object({id:z.string().max(610),layerId:z.uuid().optional(),value:z.union([z.number(),z.string().max(4096)]),unit:z.string().optional()})).optional(),
    png: z.string().max(2_500_000).regex(/^iVBORw0KGgo[A-Za-z0-9+/=]+$/).optional(),
    report: report.optional(),
    table: z.union([z.object({
      total:count,nextOffset:count.optional(),
      sheets:z.array(z.object({
        name:z.string().max(31),columns:z.array(z.string().max(100)).max(50).optional(),
        rows:count.optional(), columnCount:count.optional(), nextColumnOffset:count.optional(),
        status:z.enum(["empty","invalid","limit"]).optional()
      })).max(20)
    }), z.object({
      sheets: z.array(z.string().max(31)).max(limits.sheets),
      columns: z.array(z.string().max(100)).max(limits.columns).optional(),
      rows: z.number().int().nonnegative().optional()
    })]).optional(),
    drawing: z.record(z.string(), z.unknown()).optional()
  })
]);

const ticket = () => randomBytes(24).toString("hex");

// Single browser writer per stdio process. Never listen on a LAN interface.
export async function createConnection(origin) {
  const ws = new WebSocketServer({
    host: "127.0.0.1", port: 0, perMessageDeflate: false, maxPayload: 5 * 1024 * 1024,
    verifyClient: ({ req }) => req.headers.origin === origin && req.url === "/canvas" &&
      req.headers.host === "127.0.0.1:" + ws.address().port
  });
  await once(ws, "listening");
  let stateListener;
  let unknown,outcome;
  let active, connectionId, pending, state, token, expires, grant, launch;
  const waiters = new Set();
  const listeners = new Set();
  const onChange = () => { for (const callback of listeners) callback(); };

  function finish(error, value) {
    if (!pending) return;
    const task = pending;
    pending = undefined;
    clearTimeout(task.timer);
    clearTimeout(task.fileTimer);
    if (error) task.reject(error);
    else task.resolve(value);
  }

  ws.on("connection", socket => {
    const timer = setTimeout(() => socket.terminate(), 8000);
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      clearTimeout(timer);
      if (socket !== active) return;
      unknown=outcome=undefined;
      active = undefined;
      connectionId = undefined;
      onChange();
      expires = Date.now() + 120_000;
      finish(new CanvasError("CANVAS_DISCONNECTED", "Canvas disconnected. Check get_canvas before retrying."));
    });
    socket.on("message", (bytes, binary) => {
      try {
        if (socket===active && pending?.batch && binary) {
          const key = pending.batch.chunk(pending.id,bytes);
          socket.send(JSON.stringify({type:"figureAck", key:pending.id+":"+key}));
          if (pending.batch.betweenFiles) {
            clearTimeout(pending.fileTimer);
            if (!pending.batch.complete) pending.fileTimer = setTimeout(pending.timeout,60_000);
          }
          return;
        }
        if (binary || (socket !== active && bytes.length > 1024)) throw new Error();
        const raw = JSON.parse(bytes.toString());
        if (socket !== active && raw?.protocol !== 3) {
          socket.close(1002, "ChiPlot protocol 3 required. Update MCP and refresh the editor.");
          return;
        }
        if (socket===active && pending?.batch && raw.type==="figure" && raw.id===pending.id) {
          const key = pending.batch.begin(raw);
          socket.send(JSON.stringify({type:"figureAck",key:pending.id+":"+key}));
          return;
        }
        const message = reply.parse(raw);
        if (socket !== active) {
          const fresh = grant && message.token === grant.token && Date.now() <= grant.expires;
          const resume = token && message.token === token && Date.now() <= expires;
          const authorized = message.type === "launch"
            ? fresh && launch && launch.marker === message.marker && launch.chartType === message.chartType && Date.now() <= launch.expires
            : message.type === "pair" && (fresh || resume);
          if (active || !authorized) {
            throw new Error();
          }
          clearTimeout(timer);
          active = socket;
          connectionId = randomUUID();
          state = status.parse(message);
          // Both kinds of ticket expire on use. Only the connected tab can resume.
          grant = launch = undefined;
          onChange();
          token = ticket();
          socket.send(JSON.stringify({ type: "paired", protocol: 3, token }));
          for (const resolve of waiters) resolve();
          return;
        }
        if (message.type === "disconnect") {
          token = undefined;
          socket.close();
        } else if (message.type === "state") {
          state = status.parse(message);
          stateListener?.();
        } else if ((message.type === "done" || message.type === "error") && message.id === pending?.id) {
          if (message.type === "error") {
            if (message.status) state = message.status;
            const error = new CanvasError(message.code ?? "VALIDATION_ERROR", message.message);
            if (state.sharePreview && message.dataInfo) error.dataInfo=message.dataInfo;
            if (state.sharePreview && message.issues) error.issues = message.issues;
            return finish(error);
          }
          if (pending.batch && (message.revision!==pending.base || state.revision!==pending.base ||
              message.chartType!==state.chartType)) {
            return finish(new CanvasError("REVISION_CONFLICT","Chart changed during export."));
          }
          if (pending.batch && !pending.batch.complete)
            return finish(new ExportError("EXPORT_TRANSFER_FAILED","Incomplete batch."));
          state = status.parse(message);
          if (unknown && pending.sync) {
            const record=state.operations?.find(r=>r.id===unknown.id&&r.base===unknown.base)
            outcome={baseRevision:unknown.base,status:record?.status??'unknown',revision:record?.revision}
            if(record)unknown=undefined
          }
          finish(null, { ...message, connectionId });
        }
      } catch (error) {
        if (socket===active && pending?.batch) finish(error instanceof ExportError || error instanceof FileError ? error :
          new ExportError("EXPORT_TRANSFER_FAILED","Invalid export transfer."));
        socket.terminate();
      }
    });
  });

  function check(command) {
    if (!active) throw new CanvasError("CANVAS_DISCONNECTED", "No chart connected. Launch the chart, then check get_canvas.");
    if ((command.baseRevision !== undefined || command.connectionId !== undefined) && command.connectionId !== connectionId) {
      throw new CanvasError("CONNECTION_CHANGED", "The canvas connection changed. Check get_canvas and confirm the target.");
    }
    if (pending) throw new CanvasError("CANVAS_BUSY", "The canvas is busy. Wait for the current command.");
    if(unknown&&command.op!=='sync')throw new CanvasError('OPERATION_UNCERTAIN','Check get_canvas before continuing. Do not replay.')
    const base = command.baseRevision;
    if (base === undefined || base === state.revision) return;
    if (base > 0 && base < state.revision && !state.versions.includes(base)) {
      throw new CanvasError("REVISION_EXPIRED", "The base revision is no longer retained.");
    }
    // Only the browser can verify the intervening history after flushing manual edits.
    if (command.op === "update" && command.onConflict === "retry_latest" && state.retryLatest &&
        base > 0 && base < state.revision) return;
    throw new CanvasError("REVISION_CONFLICT", "The canvas has changed. Review the current revision before editing.");
  }

  return {
    check,
    status() {
      return active ? { connected: true, connectionId, busy: !!pending, ...state, outcome } : { connected: false };
    },
    wait(ms) {
      if (active || !ms) return;
      return new Promise(resolve => {
        const done = () => { waiters.delete(done); clearTimeout(timer); resolve(); };
        const timer = setTimeout(done, ms);
        waiters.add(done);
      });
    },
    onState(callback){stateListener=callback;},
    onConnectionChange(callback) { listeners.add(callback); },
    issueLaunch(chartType) {
      if (active) throw new Error("A chart is already connected.");
      launch = { chartType, marker: ticket(), expires: Date.now() + 120_000 };
      return launch.marker;
    },
    issueGrant() {
      if (active) throw new Error("A canvas is already connected. Disconnect it before switching tabs.");
      grant = { token: ticket(), expires: Date.now() + 10_000 };
      return { port: ws.address().port, token: grant.token };
    },
    async run(command, file, batch) {
      check(command);
      const socket = active;
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const timeout = () => {
          if (pending?.id!==id) return;
          if(!batch&&state.operationStatus===1&&['draw','update','layers','data','restore'].includes(command.op)&&command.baseRevision!==undefined&&(command.op!=='layers'||command.action==='apply')&&!command.validate){
            unknown={id,base:command.baseRevision}
            return finish(new CanvasError('OPERATION_UNCERTAIN','Check get_canvas. Do not replay.'))
          }
          if (batch) finish(new ExportError("EXPORT_TIMEOUT" ,"Image export timed out. Check status before retrying."));
          else finish(new CanvasError("RENDER_TIMEOUT", "Render timeout. Check get_canvas before retrying."));
          socket.terminate();
        };
        const timer = setTimeout(timeout, batch ? 180_000 : 45_000);
        if(command.op!=='sync')outcome=undefined
        pending = { id, sync:command.op==='sync',timer, resolve, reject, batch, base:command.baseRevision, timeout };
        if (batch) pending.fileTimer = setTimeout(timeout,60_000);
        try {
          const { connectionId: localId, ...request } = command;
          socket.send(JSON.stringify({ ...request, id, bytes: file?.length ?? 0 }));
          if (file) socket.send(file);
        } catch {
          finish(new CanvasError("CANVAS_DISCONNECTED", "Canvas send failed. Reconnect and check the current version."));
          socket.terminate();
        }
      });
    },
    close() {
      for (const resolve of waiters) resolve();
      for (const socket of ws.clients) socket.terminate();
      ws.close();
    }
  };
}
