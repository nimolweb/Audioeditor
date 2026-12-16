'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,name),'utf8');
const tick = () => new Promise(resolve=>setImmediate(resolve));

test('bundled recorder duplicates mono, flushes the last stereo frame and closes',()=>{
  let Processor;
  const blocks=[];
  vm.runInNewContext(read('frontend/recorder.js'),{
    AudioWorkletProcessor:class {port={postMessage:data=>blocks.push(data)};},
    registerProcessor(name,C){assert.equal(name,'capture');Processor=C;}
  });
  const recorder=new Processor();
  assert.equal(recorder.process([[new Float32Array(8192).fill(0.25)]]),true);
  assert.equal(blocks[0].byteLength,65536);
  assert.ok(new Float32Array(blocks[0]).every(x=>x===0.25));
  recorder.process([[[0.5],[-0.25]]]);
  recorder.port.onmessage();
  assert.deepEqual([...new Float32Array(blocks[1])],[0.5,-0.25]);
  assert.equal(blocks[2],null);
  assert.equal(recorder.process([[]]),false);
});

function setup(){
  const calls=[],errors=[];
  const track={stop(){calls.push('stop');}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const devices={getUserMedia:async()=>stream};
  const input={connect(){},disconnect(){}};
  let node;
  const scope={
    window:{},navigator:{mediaDevices:devices},ctx:{
      audioWorklet:{async addModule(){}},createMediaStreamSource:()=>input,
      createChannelSplitter:()=>input,destination:{}
    },
    AudioWorkletNode:class{
      constructor(){
        node=this;
        this.port={postMessage:()=>{
          this.port.onmessage({data:new Float32Array([0.25,-0.25]).buffer});
          this.port.onmessage({data:null});
        }};
      }
      connect(){} disconnect(){}
    },
    rpc:async op=>{calls.push(op);if(op==='recFinish')return {length:1};},
    work:(_,f)=>f(),replace:(label,a,b,[clip])=>calls.push([label,a,b,clip.length]),
    base64:data=>Buffer.from(data).toString('base64'), selected:()=>true,start:5,end:7,
    docName:'',analyser:{},meters:[],busy:false,recording:null,
    stop(){},initAudio(){},requestAnimationFrame(){},monitor(){},time(){},$:()=>({}),
    update(){},drawAnalysis(){},meterReset(){},showError:e=>errors.push(e.message),
    setTimeout,clearTimeout
  };
  vm.runInNewContext(read('capture.js'),scope);
  return {scope,calls,errors,devices,stream,input,track,node:()=>node};
}

test('permission denial, duplicate start and microphone disconnect recover cleanly',async()=>{
  const {scope,calls,devices,stream,track,errors}=setup();
  devices.getUserMedia=async()=>{throw {name:'NotAllowedError'};};
  await assert.rejects(scope.startRecording(),/privacy settings/);
  assert.equal(scope.busy,false);
  devices.getUserMedia=async()=>stream;
  await Promise.all([scope.startRecording(),scope.startRecording()]);
  await track.onended();
  assert.deepEqual(calls,['recStart','recBlock','stop','recFinish',['Record',5,7,1]]);
  assert.equal(scope.recording,null);
  assert.deepEqual(errors,[]);
});

test('device setup failure releases native recording, retry and discard work',async()=>{
  const {scope,input,calls}=setup();
  input.connect=()=>{throw Error('disconnected');};
  await assert.rejects(scope.startRecording(),/disconnected/);
  input.connect=()=>{};
  await scope.startRecording();
  await scope.finishRecording(true);
  assert.deepEqual(calls,['recStart','stop','recCancel','recStart','stop','recCancel']);
  assert.equal(scope.recording,null);
  assert.equal(scope.busy,false);
});

test('failed block or finalization cancels once and never inserts partial audio',async()=>{
  for(const stage of ['recBlock','recFinish']){
    const {scope,node,calls,errors}=setup();
    const rpc=scope.rpc;
    scope.rpc=async op=>{if(op===stage)throw Error(stage);return rpc(op);};
    await scope.startRecording();
    if(stage==='recBlock'){
      node().port.onmessage({data:new ArrayBuffer(8)});
      await tick();
      assert.deepEqual(errors,['recBlock']);
    }else await assert.rejects(scope.finishRecording(false),/recFinish/);
    assert.equal(scope.recording,null);
    assert.equal(scope.busy,false);
    assert.equal(calls.filter(x=>x==='recCancel').length,1);
    assert.ok(!calls.some(Array.isArray));
  }
});

test('lost final block is reported and cannot silently shorten a recording',async()=>{
  const {scope,node,calls}=setup();
  scope.setTimeout=cb=>setImmediate(cb);
  scope.clearTimeout=clearImmediate;
  await scope.startRecording();
  node().port.postMessage=()=>{};
  await assert.rejects(scope.finishRecording(false),/final audio block/);
  assert.deepEqual(calls,['recStart','stop','recCancel']);
});

test('an unanswered permission request releases the editor and closes a late stream',async()=>{
  const {scope,calls,devices,stream}=setup();
  let timeout,grant;
  scope.setTimeout=cb=>{timeout=cb;};
  devices.getUserMedia=()=>new Promise(r=>{grant=r;});
  const pending=scope.startRecording();
  await tick();timeout();
  await assert.rejects(pending,/timed out/);
  assert.equal(scope.busy,false);
  grant(stream);await tick();
  assert.deepEqual(calls,['stop']);
  assert.equal(scope.recording,null);
});

test('closing the microphone check during permission never keeps a track',async()=>{
  const {scope,calls,devices,stream}=setup();
  let grant;
  devices.getUserMedia=()=>new Promise(r=>{grant=r;});
  const abort=new AbortController();
  const pending=scope.requestMicrophone(abort.signal);
  abort.abort();
  await assert.rejects(pending,/cancelled/);
  grant(stream);await tick();
  assert.deepEqual(calls,['stop']);
});
