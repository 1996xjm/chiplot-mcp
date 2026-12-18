import path from "node:path";
import { dialogs } from "./dialogs.mjs";
import { References } from "./references.mjs";
import { localPath } from "./path.mjs";
import { checkSignal, fail } from "./errors.mjs";

export class FileSession {
  controller = new AbortController();
  refs = new References();
  directories = new Map();

  constructor(ui=dialogs()) { this.ui=ui; }

  close() {
    this.controller.abort();
    this.directories.clear();
    this.refs=new References();
  }

  request(cancel, guard=()=>{}) {
    const signal=AbortSignal.any([this.controller.signal,...(cancel?[cancel]:[])]);
    const check=()=>{ guard(); checkSignal(signal); };
    const interact=async run=>{
      check();
      const wait=AbortSignal.any([signal,AbortSignal.timeout(45000)]);
      try { return await run(wait); }
      finally { check(); checkSignal(wait); }
    };
    let roots;
    return {
      check, refs:this.refs,
      async withinRoots(file) {
        roots ??= await this.ui.roots(signal);
        check();
        if (roots?.length && !roots.some(uri=>{
          try {
            const rel=path.relative(localPath(uri),file);
            return rel!==".." && !rel.startsWith(".."+path.sep) && !path.isAbsolute(rel);
          } catch { return false; }
        })) fail("FILE_ACCESS_DENIED");
      },
      ui:this.ui,
      pick: formats=>interact(s=>this.ui.pick(formats,s)),
      confirmJSON: file=>interact(s=>this.ui.confirm("json",file,s)),
      confirmDirectory: async dir=>{
        if (this.directories.get(dir.path)!==dir.identity)
          await interact(s=>this.ui.confirm("output",dir.path,s));
      },
      rememberDirectory: dir=>this.directories.set(dir.path,dir.identity)
    };
  }
}
