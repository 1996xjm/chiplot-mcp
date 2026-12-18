import { writeFile } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { stageOutput, storage } from "./file-access/output.mjs";
import { validateDrawing, digest } from "./file-access/input.mjs";
import { inspectPath } from "./file-access/path.mjs";
import { fail } from "./file-access/errors.mjs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

import { chartSpec, limits } from "./charts.mjs";

export const maxBytes = limits.bytes;

// Codex renders a local Markdown image in the final answer. Never overwrite
// a previous turn's attachment, even after reconnecting at the same revision.
export async function previewAttachment(png) {
  const target = path.resolve(tmpdir(), `chiplot-${randomUUID()}.png`);
  await writeFile(target, Buffer.from(png, "base64"), { flag: "wx", mode: 0o600 });
  return target;
}

export function saveDrawing(target, {revision,drawing,chartType}, fileName, refs) {
  const spec=chartSpec(chartType);
  const bytes=Buffer.from(JSON.stringify(drawing) ?? "");
  if (bytes.length>maxBytes) fail("TABLE_LIMIT_EXCEEDED");
  validateDrawing(bytes,spec);
  const name=target.exact ?? (fileName ?? spec.filePrefix+"-v"+revision)+".json";
  const transaction=stageOutput(target);
  let file;
  try {
    storage(()=>writeFileSync(path.join(transaction.stage,name),bytes,{flag:"wx",mode:0o600}));
    file=transaction.publish(name);
  } finally { transaction.dispose(); }
  // Unlinking the staging name changes ctime. Register only the final identity.
  const fileRef=refs.remember({...inspectPath(file),hash:digest(bytes),revision,chartType});
  return {file,fileRef};
}
