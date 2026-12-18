import { randomUUID, createHash } from "node:crypto";
import { CanvasError } from "../connection.mjs";
import { refreshSource } from "../file-access/input.mjs";

export class Sources {
  files = new Map();
  approvals = new Map();

  stage() {
    const pending = new Map();
    return {
      bind: loaded => {
        if (!loaded) return {sourceId:randomUUID(),refreshable:false};
        const old = [...pending.values(),...this.files.values()].find(f =>
          f.path===loaded.path && f.parent===loaded.parent);
        const sourceId = old?.sourceId ?? randomUUID();
        pending.set(sourceId,{sourceId,path:loaded.path,parent:loaded.parent,
          picked:loaded.picked || old?.picked,hash:loaded.hash,stamp:loaded.stamp});
        return {sourceId,refreshable:true};
      },
      commit: () => {
        for (const [id,record] of pending) {
          this.files.delete(id);
          this.files.set(id,record);
          if (this.files.size>64) this.files.delete(this.files.keys().next().value);
        }
      }
    };
  }

  refresh({sourceId,role,targetTableId}) {
    const record=this.files.get(sourceId);
    if (!record) throw new CanvasError("DATA_SOURCE_EXPIRED","Specify the original file again.");
    return {role,targetTableId,file:{[refreshSource]:record}};
  }

  // Only a matching second request may change the policy. Hash the actual
  // bytes, not timestamps. Generated inline IDs are different on every call.
  authorize(request,bytes,validationId,paths=[]) {
    const {onMissingKeys,onStyleConflict,operations,tables,...base}=request;
    const cascade=operations?.filter(op=>op.onDependents).map(op=>op.tableId) ?? [];
    const hash=createHash("sha256").update(JSON.stringify({...base,paths,
      tables:tables?.map(({sourceId,refreshable,...entry})=>entry),
      operations:operations?.map(({onDependents,...op})=>op)}))
      .update(bytes??"").digest("hex");
    const prior=this.approvals.get(validationId);
    if (onMissingKeys || onStyleConflict || cascade.length || validationId) {
      this.approvals.delete(validationId);
      // A dry run can disclose further conflicts after the first remedy.
      // Require every previous policy again, without extending the first TTL.
      const impacts=prior?.impacts??[];
      const requires=code=>impacts.some(item=>item.code===code);
      const deletions=impacts.filter(item=>item.code==="DATA_TABLE_IN_USE");
      if (!prior || prior.expires<Date.now() || prior.hash!==hash ||
          !!onMissingKeys!==requires("DATA_RELATION_CONFLICT") ||
          !!onStyleConflict!==requires("DATA_STYLE_CONFLICT") ||
          cascade.length!==deletions.length || deletions.some(item=>!cascade.includes(item.tableId)))
        throw new CanvasError("DATA_VALIDATION_EXPIRED","Check the current impact again before confirming.");
      request.approved=impacts;
    }
    return error=>{
      if (!["DATA_RELATION_CONFLICT","DATA_STYLE_CONFLICT","DATA_TABLE_IN_USE"].includes(error.code) || !(error.dataInfo?.tableId||error.dataInfo?.inputName)) return;
      const impact={code:error.code,tableId:error.dataInfo.tableId,inputName:error.dataInfo.inputName};
      const previous=prior?.impacts??[];
      if (previous.some(i=>i.code===impact.code && i.tableId===impact.tableId && i.inputName===impact.inputName)) return;
      const id=randomUUID();
      this.approvals.set(id,{hash,impacts:[...previous,impact],expires:prior?.expires??Date.now()+120000});
      if (this.approvals.size>32) this.approvals.delete(this.approvals.keys().next().value);
      error.dataInfo.validationId=id;
    };
  }
}
