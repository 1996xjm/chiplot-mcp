import { z } from "zod";
import { parameterPrompts } from "./prompts.mjs";
import { limits } from "./charts.mjs";
import { CanvasError } from "./connection.mjs";
import path from "node:path";
import { fileReader, fileSource } from "./file-access/input.mjs";
const maxBytes=limits.bytes;

const cell = z.union([z.string(), z.number(), z.null()]);
export const sheet = z.string().min(1).max(31).optional();
const field = z.string().trim().min(1).max(100);
const key = z.string().min(1).max(100).refine(k=>!["constructor","__proto__","prototype"].includes(k));
// Zod records discard __proto__ during parsing. Check raw keys before that step.
export const mapping = z.preprocess((value,ctx)=>{
  if (value && Object.hasOwn(value,"__proto__")) ctx.addIssue("Invalid mapping key.");
  return value;
},z.record(key,field).refine(o=>Object.keys(o).length<=limits.columns));
const rules = mapping.refine(o=>Object.keys(o).length>0,"Specify a rule.").optional();

export const tableInputs = {
  tables: z.array(z.strictObject({
    role: field, targetTableId:z.string().refine(v=>z.uuid().safeParse(v).success).optional(), name: field.optional(), sheet,
    file: fileSource.optional().describe(parameterPrompts.file),
    data: z.union([z.array(z.array(cell)).min(2), z.string().min(1)]).optional().describe(parameterPrompts.data),
    columns: mapping.optional(), prepare: rules
  })).min(1).max(limits.tables).optional().describe(parameterPrompts.tables),
  relations: rules
};

function checkSize(size) {
  if (size > maxBytes) throw new CanvasError("TABLE_LIMIT_EXCEEDED", "Total input exceeds 4 MiB.");
}

// Use the same UTF-8 CSV reader as a local file. Type inference, mapping and
// missing/duplicate handling stay in the native chart's input adapter.
function encodeRows(rows, maxRows) {
  if (rows.length - 1 > maxRows) throw new CanvasError("TABLE_LIMIT_EXCEEDED", `At most ${maxRows} data rows are allowed.`);
  const width = rows[0].length;
  if (!width || rows[0].some(name => typeof name !== "string" || !name.trim())) {
    throw new Error("Row 1 must contain nonempty column names.");
  }
  let size = 0;
  const lines = [];
  for (const [index, row] of rows.entries()) {
    if (row.length !== width) throw new Error(`Row ${index + 1} must have ${width} cells to match the header.`);
    size += width - 1 + (index ? 1 : 0);
    const fields = row.map(value => {
      const raw = value === null ? "" : String(value);
      size += Buffer.byteLength(raw);
      checkSize(size);
      if (!/[",\r\n]/.test(raw)) return raw;
      const escaped = raw.replaceAll('"', '""');
      size += 2 + escaped.length - raw.length;
      checkSize(size);
      return '"' + escaped + '"';
    });
    lines.push(fields.join(","));
  }
  return Buffer.from(lines.join("\n"));
}


function checkRules(input, allowed) {
  for (const [field, value] of Object.entries(input ?? {})) {
    if (!Object.hasOwn(allowed ?? {}, field) || !allowed[field].includes(value)) {
      throw new CanvasError("TABLE_REPAIR_ERROR", "Unsupported preparation or repair option.");
    }
  }
}

export function checkRoles(spec, tables) {
  const counts = new Map(spec.tables.map(rule => [rule.role, 0]));
  for (const table of tables) {
    const rule = spec.tables.find(rule => rule.role === table.role);
    if (!rule) throw new CanvasError("TABLE_ROLE_ERROR", "Unknown role. Check describe_chart.");
    counts.set(rule.role, counts.get(rule.role) + 1);
    const keys = Object.keys(table.columns ?? {});
    if (table.columns && (rule.requiredColumns.some(key => !keys.includes(key)) ||
        keys.some(key => ![...rule.requiredColumns, ...rule.optionalColumns].includes(key)) ||
        new Set(Object.values(table.columns)).size !== keys.length)) {
      throw new CanvasError("TABLE_SCHEMA_ERROR", "Specify distinct mappings for all required columns of " + rule.role);
    }
    checkRules(table.prepare, rule.prepare);
  }
  for (const { role, minCount, maxCount } of spec.tables) {
    if (counts.get(role) < minCount || counts.get(role) > maxCount)
      throw new CanvasError("TABLE_ROLE_ERROR", `Expected ${minCount}–${maxCount} table(s) for ${role}.`);
  }
}

// Each command owns its file cache. Only indices and byte lengths travel in JSON.
export async function packInput(access, spec, { tables, relations, drawingFile, file, sheet }) {
  if ([tables, drawingFile, file].filter(x => x !== undefined).length !== 1 ||
      (relations && !tables) || (sheet && !file)) throw new Error("Choose one input mode.");
  if (tables) {
    if (!access.updating && tables.some(t=>t.targetTableId)) throw new Error("targetTableId requires replace.");
    checkRoles(spec, tables);
    checkRules(relations, spec.repairs);
  }
  const entries = tables ?? [{file: drawingFile ?? file, sheet}];
  const sources = [], buffers = [], inputs = [], cache = new Map();
  const read=fileReader(access,drawingFile ? spec : undefined);
  const references=[];
  let total = 0;
  for (const {file, data, ...mapping} of entries) {
    if ((file === undefined) === (data === undefined)) throw new Error("Provide exactly one of file or data.");
    const loaded=file===undefined ? undefined : await read(file,maxBytes-total);
    const name=loaded ? path.basename(loaded.path) : "inline.csv";
    if (mapping.sheet && !/\.xlsx$/i.test(name)) throw new Error("sheet requires an Excel file.");
    if (loaded) references.push({tableIndex:inputs.length,loaded});
    let index = loaded && cache.get(loaded);
    if (index === undefined) {
      const bytes = loaded ? loaded.bytes : typeof data === "string"
        ? Buffer.from(data) : encodeRows(data, spec.tables.find(rule => rule.role === mapping.role).maxRows);
      if (typeof data === "string" && !data.trim()) throw new Error("Provide CSV with headers and rows.");
      total += bytes.length;
      checkSize(total);
      index = sources.length;
      sources.push({ name, format: name.split(".").at(-1).toLowerCase(), bytes: bytes.length });
      buffers.push(bytes);
      if (loaded) cache.set(loaded, index);
    }
    inputs.push({ ...mapping, source: index, ...access.stage?.bind(loaded) });
  }
  return {
    paths:references.map(({loaded})=>loaded.path),
    remember() {
      access.stage?.commit();
      return references.map(({tableIndex,loaded})=>({tableIndex,fileRef:access.refs.remember(loaded)}));
    },
    manifest: { sources, ...(tables ? { tables: inputs, relations } : drawingFile ? { drawingFile: true } : { sheet }) },
    bytes: buffers.length === 1 ? buffers[0] : Buffer.concat(buffers, total)
  };
}
