'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../src-tauri',name),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function check(){
  const elements=new Map();
  function $(key){
    if(!elements.has(key))elements.set(key,{dataset:{},hidden:true,isConnected:true});
    return elements.get(key);
  }
  const modal=Object.assign(new EventTarget(),{open:true});
  const document=new EventTarget(),window=new EventTarget();
  const contexts=[],grants=[];
  let input,source,stops=0;
  const track={stop(){stops++;},readyState:'live'};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const devices={getUserMedia:async opts=>{grants.push(opts);return stream;}};
  const node=()=>({connect(){},disconnect(){}});
  const env={
    navigator:{mediaDevices:devices},AbortController,setTimeout,clearTimeout,
    document,window,$,stop(){},dialog:()=>modal,
    AudioContext:class {
      constructor(){contexts.push(this);this.sampleRate=48000;}
      async resume(){}
      async close(){this.closed=true;}
      audioWorklet={async addModule(file){assert.equal(file,'recorder.js');}};
      createBuffer(ch,n,hz){
        assert.deepEqual([ch,n,hz],[2,19200,48000]);
        const data=[new Float32Array(n),new Float32Array(n)];
        return {getChannelData:c=>data[c]};
      }
      createBufferSource(){return source={...node(),start(){}};}
      createMediaStreamSource(s){assert.equal(s,stream);return node();}
    },
    AudioWorkletNode:class{
      constructor(ctx,type){assert.equal(type,'capture');input=this;this.port={};}
      connect(){} disconnect(){}
    }
  };
  vm.runInNewContext(read('capture.js')+'\n'+read('devices.js')+'\naudioCheck();',env);
  return {$,modal,window,document,contexts,devices,grants,track,stream,stops:()=>stops,
    input:()=>input,source:()=>source};
}

test('speaker controls isolate channels, never request a microphone and release the context',async()=>{
  const d=check();
  for(const [side,name] of ['Left','Right'].entries()){
    const { $ }=d;
    $('#check'+name).onclick();await tick();
    const {buffer}=d.source();
    const pcm=buffer.getChannelData(side);
    assert.ok(pcm.some(x=>Math.abs(x)>.001));
    assert.ok(pcm.every(x=>Math.abs(x)<=.25));
    assert.ok(buffer.getChannelData(1-side).every(x=>x===0));
    d.source().onended();
    assert.ok(d.contexts[side].closed);
  }
  assert.equal(d.grants.length,0);
});

test('silence, speech level and clipping all close the input without timeline or storage access',async()=>{
  for(const [level,label] of [[0,'quiet'],[.23,'signal'],[1,'high']]){
    const d=check();
    d.$('#checkMic').onclick();await tick();
    for(let i=0;i<18;i++)d.input().port.onmessage({data:new Float32Array(16384).fill(level).buffer});
    assert.equal(d.$('#checkStatus').dataset.result,label);
    assert.equal(d.stops(),1);
    assert.equal(d.input().port.onmessage,null);
    assert.ok(d.contexts[0].closed);
  }
});

test('permission denial, retry, unplug, stop and hidden tab release all tracks',async()=>{
  const d=check(),get=d.devices.getUserMedia;
  const start=async()=>{d.$('#checkMic').onclick();await tick();};
  d.devices.getUserMedia=async()=>{throw {name:'NotAllowedError'};};
  await start();
  assert.match(d.$('#checkStatus').textContent,/permission denied/);
  d.devices.getUserMedia=get;
  await start();d.track.onended();
  assert.match(d.$('#checkStatus').textContent,/disconnected/);
  await start();d.$('#checkStop').onclick();
  await start();d.document.hidden=true;d.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(d.stops(),3);
  assert.ok(d.contexts.every(ctx=>ctx.closed));
});

test('closing the panel before a delayed grant closes that stream and never starts capture',async()=>{
  const d=check();let grant;
  d.devices.getUserMedia=()=>new Promise(r=>{grant=r;});
  d.$('#checkMic').onclick();await tick();
  d.modal.open=false;d.modal.dispatchEvent(new Event('close'));
  grant(d.stream);await tick();
  assert.equal(d.stops(),1);
  assert.equal(d.input(),undefined);
  assert.ok(d.contexts[0].closed);
});
