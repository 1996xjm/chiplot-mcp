import assert from "node:assert/strict";
import sets from "../contracts/controls/sets.json" with {type:"json"};
import { chartSpecs, layerSpecs } from "../charts.mjs";
import snapshot from "../contracts/controls/snapshot.json" with {type:"json"};

export function extract(key,controls) {
  const spec=[...chartSpecs,...layerSpecs].find(s=>(s.chartType??s.type)===key);
  const paths=Object.assign({},spec.quickControls,...spec.controlSets.map(name=>sets[name]));
  return Object.fromEntries(Object.entries(paths).map(([name,path])=>{
    const found=controls.find(t=>JSON.stringify(t.path)===JSON.stringify(path));
    assert(found,key+" "+path);
    const {type,unit,options,enabledBy,min,max}=found;
    return [name,{path,type,unit,options:options?.length<=8?options:undefined,enabledBy,min,max}];
  }));
}
export function verify(key,controls) {
  assert.deepEqual(JSON.parse(JSON.stringify(extract(key,controls))),snapshot[key]);
}
