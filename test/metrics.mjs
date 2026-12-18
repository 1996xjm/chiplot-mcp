import { encode } from "gpt-tokenizer/encoding/o200k_base";
export function measure(value) {
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return { bytes: Buffer.byteLength(s), tokens: encode(s).length };
}
export async function definitions(client) {
  const instructions = client.getInstructions(), list = await client.listTools();
  return { version:client.getServerVersion().version, instructions:measure(instructions), list:measure(list),
    discoveryEstimate:measure(list.tools.map(({name,description}) => ({name,description:description+"\n"+instructions}))),
    tools:Object.fromEntries(list.tools.map(t => [t.name,measure(t)])) };
}
// Normalize volatile IDs and paths. Never serialize credentials or PNGs to the report.
export function record(name,args,result,ms) {
  const norm = value => JSON.stringify(value, (k,v) => {
    if (k==="data" && typeof v==="string" && v.startsWith("iVBORw0")) return undefined;
    if (typeof v!=="string") return v;
    if (k==="file" && /\.(xlsx|tsv|csv)$/i.test(v)) return "/data/"+v.split(/[\\/]/).pop();
    return v.replace(/#chiplot=.*/, "#ticket").replace(/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/gi,"<id>")
      .replace(/\/[^"]+\.(json|png)$/,"/output.$1");
  });
  const png = result.content.find(item=>item.type==="image");
  const b = png && Buffer.from(png.data,"base64");
  return {name, ms:Math.round(ms), revision:result.structuredContent?.revision,
    request:measure(norm({name,arguments:args})), response:measure(norm(result)),
    image:b && {bytes:b.length,width:b.readUInt32BE(16),height:b.readUInt32BE(20)}};
}
