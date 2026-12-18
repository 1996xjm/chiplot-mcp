import { randomUUID } from "node:crypto";
import { fail } from "./errors.mjs";

export class References {
  #entries = new Map();

  get(id) {
    const entry = this.#entries.get(id);
    if (!entry) fail("FILE_REFERENCE_EXPIRED");
    return entry;
  }

  find(path) {
    return [...this.#entries.values()].find(entry => entry.path === path);
  }

  remember({path,stamp,size,hash,picked,chartType,revision}) {
    const prior = this.find(path);
    if (prior) this.#entries.delete(prior.fileRef);
    const same = prior?.stamp===stamp && prior.hash===hash;
    const fileRef = same ? prior.fileRef : "f_"+randomUUID();
    this.#entries.set(fileRef,{fileRef,path,stamp,size,hash,chartType,
      revision:revision ?? (same ? prior.revision : undefined),picked:picked || (same && prior.picked)});
    if (this.#entries.size>64) this.#entries.delete(this.#entries.keys().next().value);
    return fileRef;
  }
}
