import { test } from "node:test";
import assert from "node:assert/strict";
import { dialogs, macPickerTypes } from "../file-access/dialogs.mjs";
import { FileSession } from "../file-access/permissions.mjs";
import { FileError } from "../file-access/errors.mjs";

test("macOS uses native file type identifiers for table and drawing pickers",()=>{
  assert.deepEqual(macPickerTypes(["xlsx"]),["org.openxmlformats.spreadsheetml.sheet"]);
  assert.deepEqual(macPickerTypes(["xlsx","csv","tsv"]),[
    "org.openxmlformats.spreadsheetml.sheet","public.comma-separated-values-text","public.tab-separated-values-text"
  ]);
  assert.deepEqual(macPickerTypes(["json"]),["public.json"]);
  assert.throws(()=>macPickerTypes(["xlsm"]),{code:"FILE_TYPE_UNSUPPORTED"});
});

test("form capable clients must explicitly accept true, never fall through on rejection",async()=>{
  for(const result of [{action:"cancel"},{action:"decline"},{action:"accept",content:{allow:false}}]) {
    const ui=dialogs({getClientCapabilities:()=>({elicitation:{form:{}}}),elicitInput:async()=>result},
      async()=>assert.fail("unexpected fallback"));
    await assert.rejects(ui.confirm("json","/test.json"),{code:"FILE_PERMISSION_DENIED"});
  }
});
test("no form uses local dialogs, headless is fail-closed, picker cancellation stops",async()=>{
  for (const caps of [{},{elicitation:{url:{}}}]) {
    const ui=dialogs({getClientCapabilities:()=>caps},async (_s,formats,msg)=>{
      if (formats) return "";
      assert(msg.includes("/data"));
      return "yes";
    });
    await ui.confirm("output","/data");
    await assert.rejects(ui.pick(["csv"]),{code:"FILE_SELECTION_CANCELLED"});
  }
  const headless=dialogs(null,async()=>{throw new FileError("FILE_CONFIRMATION_REQUIRED");});
  await assert.rejects(headless.confirm("json","/file"),{code:"FILE_CONFIRMATION_REQUIRED"});
});
test("cancel, disconnect and intervening edits invalidate pending local UI",async()=>{
  for (const reason of ["cancel","disconnect","edit"]) {
    const controller=new AbortController();
    let release,stale=false;
    const session=new FileSession(dialogs(null,async()=>new Promise(resolve=>{release=resolve;})));
    const request=session.request(controller.signal,()=>{if(stale)throw Error("REVISION_CONFLICT");});
    const pending=request.confirmDirectory({path:"/data",identity:"test"});
    if(reason==="disconnect") session.close();
    if(reason==="cancel") controller.abort();
    if(reason==="edit") stale=true;
    release("yes");
    await assert.rejects(pending,reason==="edit"?/REVISION_CONFLICT/:{code:"FILE_SELECTION_CANCELLED"});
    assert.equal(session.directories.size,0);
  }
});
