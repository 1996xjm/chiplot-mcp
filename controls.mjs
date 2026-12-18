import { z } from "zod";
import { parameterPrompts } from "./prompts.mjs";

// The browser owns the live control definitions. Limit the wire format in
// both directions without duplicating a list of native fields here.
// Keep Zod's exact UUID check without repeating its regex in every schema.
const uuid = z.uuid();
export const handle = z.string().refine(v=>uuid.safeParse(v).success,"Invalid UUID.");
const name = z.string().min(1).max(200).refine(
  key => !["__proto__", "prototype", "constructor"].includes(key), "Invalid control name."
);
const path = z.array(name).length(3).describe(parameterPrompts.path);
const value = z.union([
  z.boolean(), z.number(), z.string().max(4096),
  z.array(z.string().regex(/^#[a-f\d]{6}$/i)).max(2000),
  z.array(z.number()).max(65),
  z.array(z.array(z.number()).length(2)).max(63)
]);
const unit = z.enum(["px", "pt", "mm"]);

const change = z.strictObject({
  id:name.optional(), role:z.enum(["category","value"]).optional(), op:z.enum(["set","add","step","reset","copy","multiply"]).optional(),
  layerId:handle.optional(),from:handle.optional(),
  path,
  value: value.describe(parameterPrompts.value),
  unit: unit.optional().describe(parameterPrompts.unit)
});
export const drawChanges = z.array(change).max(2500);
export const changes = drawChanges.min(1);

export const controlQuery = {
  detail: z.enum(["compact","full"]).optional(),
  tab: name.optional(), group: name.optional(), field: name.optional(),
  search: z.string().trim().min(1).max(100).optional().describe(parameterPrompts.search),
  offset: z.number().int().min(0).max(10000).optional().describe(parameterPrompts.offset),
  limit: z.number().int().min(1).max(200).optional().describe(parameterPrompts.limit)
};

const control = z.object({
  mode: z.enum(["auto","manual"]).optional(),
  path, type: z.enum(["number", "boolean", "option", "color", "text", "intervals", "weights", "palette"]),
  value:value.optional(), valueCount:z.number().int().nonnegative().optional(),
  optionCount:z.number().int().nonnegative().optional(), requiresFull:z.boolean().optional(), options: z.array(z.string().max(100)).max(256).optional(),
  min: z.number().optional(), max: z.number().optional(), step: z.number().optional(),
  unit: z.enum(["px", "deg"]).optional(), hint: z.string().max(400).optional(),
  enabledBy: z.array(path).max(4).optional()
}).refine(item=>item.value!==undefined || (item.requiresFull && item.valueCount!==undefined)).transform(item => {
  // Suggest an input unit without rescaling the returned value, range or step.
  if (item.type !== "number" || item.unit !== "px") return item;
  const field = item.path[2];
  const preferredUnit = field === "font-size" || field === "stroke-width" ? "pt" : "mm";
  return { ...item, preferredUnit };
});
const page = z.object({
  source: z.enum(["current", "defaults"]),
  total: z.number().int().nonnegative()
});
export const controlResult = z.union([
  page.extend({ groups: z.array(z.object({tab: name, group: name, count: z.number().int().positive()})).max(256) }),
  page.extend({ controls: z.array(control).max(200), nextOffset: z.number().int().positive().optional() })
]);

export {compactPage} from "./contracts/controls/compact.mjs";

// A targeted compact query normally fits in one page. Respect explicit bulk
// requests (up to 200) and never split a control across pages.
export function controlPage(result, query) {
  if (!result.controls || query.detail==="full" || query.limit!==undefined ||
      Buffer.byteLength(JSON.stringify(result))<=4096) return result;
  const page={...result,controls:[],nextOffset:result.total};
  for (const control of result.controls) {
    page.controls.push(control);
    if (page.controls.length>1 && Buffer.byteLength(JSON.stringify(page))>4096) {
      page.controls.pop();
      break;
    }
  }
  if (page.controls.length===result.controls.length) return result;
  page.nextOffset=(query.offset??0)+page.controls.length;
  return page;
}
