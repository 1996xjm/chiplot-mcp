import assert from "node:assert/strict";
import {test} from "node:test";
import {once} from "node:events";
import {mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import WebSocket from "ws";
import {inspectPath} from "../file-access/path.mjs";
import {createBatch, availableFormats} from "../figure-export.mjs";
import {createConnection} from "../connection.mjs";

const state={chartType:"barPlot",revision:2,versions:[1,2],sharePreview:false,
  figureExport:{version:1,formats:["svg","png","jpg","pdf"]}};
const args={fileName:"测试",baseRevision:2,outputs:[{format:"svg"}]};
const bytes=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="5" height="6"/></svg>');
const header={format:"svg",mime:"image/svg+xml",index:0,bytes:bytes.length,width:20,height:30,
  sha256:createHash("sha256").update(bytes).digest("hex")};
function packet(id,seq=0,data=bytes,index=0){
  const buffer=Buffer.alloc(41);
  buffer.write(id);buffer[36]=index;buffer.writeUInt32BE(seq,37);
  return Buffer.concat([buffer,data]);
}
function workspace(t){
  const root=realpathSync(mkdtempSync(join(tmpdir(),"cp-export-")));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
test("only configured outputs, verified formats and safe names", t=>{
  const root=workspace(t);
  assert.deepEqual(availableFormats(state),["svg","png","jpg"]);
  assert.throws(()=>createBatch({dir:inspectPath(root,true),check(){},remember(){}},args,{...state,figureExport:undefined}),{code:"UNSUPPORTED_CAPABILITY"});
  for (const fileName of ["/root","../x","a/b","a\\b","nul","aux.jpg","CON","com1","a.","x:y","a\0x","x\ny"])
    assert.throws(()=>createBatch({dir:inspectPath(root,true),check(){},remember(){}},{...args,fileName},state));
  for(const request of [{format:"eps"},{format:"pdf"},{format:"svg",dpi:300},{format:"png",scale:1,dpi:150}])
    assert.throws(()=>createBatch({dir:inspectPath(root,true),check(){},remember(){}},{...args,outputs:[request]},state));
  assert.deepEqual(readdirSync(root),[]);
});
test("duplicate batches never overwrite and valid multi-chunk files publish atomically",t=>{
  const root=workspace(t),id=randomUUID();
  for(let n=1;n<=2;n++) {
    const batch=createBatch({dir:inspectPath(root,true),check(){},remember(){}},args,state);
    batch.begin(header);
    batch.chunk(id,packet(id,0,bytes.subarray(0,25)));
    assert(!batch.complete);
    batch.chunk(id,packet(id,1,bytes.subarray(25)));
    const [f]=batch.commit();
    batch.dispose();
    assert.deepEqual(readFileSync(f.path),bytes);
    assert.equal(readdirSync(root).length,n);
  }
});
test("corrupt or incomplete transfers never publish partial files",t=>{
  const root=workspace(t),id=randomUUID();
  for(const corrupt of [
    b=>b.begin({...header,index:1}), b=>b.begin({...header,mime:"image/png"}),
    b=>b.begin({...header,bytes:64*1024*1024+1}),
    b=>{b.begin({...header,sha256:"a".repeat(64)});b.chunk(id,packet(id))},
    b=>{b.begin({...header,bytes:10});b.chunk(id,packet(id))},
    b=>{b.begin(header);b.chunk(id,packet(id,0,Buffer.alloc(bytes.length)))},
    b=>{b.begin(header);b.chunk(id,packet(randomUUID()))},
    b=>{b.begin(header);b.chunk(id,packet(id,2))},
    b=>{b.begin(header);b.chunk(id,packet(id,0,bytes,1))},
    b=>{b.begin(header);b.chunk(id,packet(id,0,bytes.subarray(0,20)));b.chunk(id,packet(id))},
    b=>{b.begin(header);b.chunk(id,packet(id));b.commit()}
  ]) {
    const b=createBatch({dir:inspectPath(root,true),check(){},remember(){}},{...args,outputs:[...args.outputs,...args.outputs]},state);
    try{assert.throws(()=>corrupt(b),{code:"EXPORT_TRANSFER_FAILED"})}finally{b.dispose()}
    assert.deepEqual(readdirSync(root),[]);
  }
});
for(const scenario of ["disconnect","revision","truncated","wrong sequence"]) {
  test("real v3 socket rejects "+scenario, {timeout:5000},async t=>{
    const root=workspace(t),origin="https://chiplot.online",canvas=await createConnection(origin);
    const grant=canvas.issueGrant(),socket=new WebSocket("ws://127.0.0.1:"+grant.port+"/canvas",{origin});
    t.after(()=>{socket.terminate();canvas.close()});
    await once(socket,"open");
    const send=o=>socket.send(JSON.stringify(o));
    send({...state,type:"pair",protocol:3,token:grant.token});
    await once(socket,"message");
    const batch=createBatch({dir:inspectPath(root,true),check(){},remember(){}},args,state);
    try {
      const job=canvas.run({op:"exportFigure",...args,connectionId:canvas.status().connectionId},undefined,batch);
      const {id}=JSON.parse((await once(socket,"message"))[0]);
      send({...header,type:"figure",id});
      await once(socket,"message");
      if(scenario==="disconnect")socket.terminate();
      else if(scenario==="wrong sequence")socket.send(packet(id,1));
      else {
        if(scenario==="revision"){
          socket.send(packet(id));await once(socket,"message");
        }
        send({...state,type:"done",id,revision:scenario==="revision"?3:2});
      }
      await assert.rejects(job,{code:scenario==="revision"?"REVISION_CONFLICT":
        scenario==="disconnect"?"CANVAS_DISCONNECTED":"EXPORT_TRANSFER_FAILED"});
    } finally {batch.dispose()}
    assert.deepEqual(readdirSync(root),[]);
  });
}
