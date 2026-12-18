import { fileURLToPath } from "node:url";
import path from "node:path";
import { ElicitRequestSchema, ListRootsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export async function startClient(dir, site = "https://chiplot.online", {internal = true,name = "chiplot-test", temp, server, measureExport = false, countReads = false, approve=()=>true,roots,nativeDialogs=false} = {}) {
  const entry = server || process.env.CHIPLOT_TEST_SERVER || fileURLToPath(new URL("../server.mjs", import.meta.url));
  const transport = new StdioClientTransport({
    command: process.execPath,
    env: { ...(internal&&{CHIPLOT_INTERNAL_FIXTURE:"1"}),CHIPLOT_TEST_SERVER:entry, CHIPLOT_FIXTURE:dir||"", ...(countReads && {CHIPLOT_COUNT_READS:"1"}), ...(measureExport && {CHIPLOT_TIMING:"1"}),
      ...(temp && {TMPDIR:temp,TMP:temp,TEMP:temp}) },
    args: [fileURLToPath(new URL("./isolated.mjs",import.meta.url)), "--manual","--site",site]
  });
  const client = new Client({name,version:"1.0.0"},{capabilities:{...(!nativeDialogs && {elicitation:{form:{}}}),...(roots && {roots:{}})}});
  if (!nativeDialogs) client.setRequestHandler(ElicitRequestSchema,async ({params})=>
    await approve(params) ? {action:"accept",content:{allow:true}} : {action:"decline"});
  if (roots) client.setRequestHandler(ListRootsRequestSchema,async ()=>({roots}));
  await client.connect(transport);
  // Mirror an Agent: reuse only an observed connection, never fetch it implicitly.
  let connectionId;
  async function call(name, args = {}) {
    // Short fixture names are resolved by the test client only.
    if (dir) {
      args=structuredClone(args);
      for (const obj of [args,...(Array.isArray(args.tables)?args.tables:[])])
        for (const key of ["file","drawingFile"])
          if (typeof obj?.[key]==="string" && !/[\\/:]/.test(obj[key])) obj[key]=path.join(dir,obj[key]);
    }
    const input = args.baseRevision === undefined ? args : { connectionId, ...args };
    const result = await client.callTool({ name, arguments: input });
    const meta = result.structuredContent;
    if (meta?.connected === false) connectionId = undefined;
    if (!result.isError && meta?.connectionId) connectionId = meta.connectionId;
    return result;
  }
  return { client, call };
}
