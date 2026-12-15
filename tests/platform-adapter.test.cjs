'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const P=require('../app/platform.js');
function fake(){
  const handlers={},sent=[];
  return {sent,addEventListener(type,fn){handlers[type]=fn;},emit(type,data){handlers[type]({data});},
    postMessage(message){sent.push({message});},
    postMessageWithAdditionalObjects(message,files){sent.push({message,files});}};
}
test('WebView2 replies correlate out of order; progress is monotonic; late replies ignored',async()=>{
  const host=fake(),a=P.create(P.webview(host)),progress=[];
  const x=a.request('effect',{effect:'gain',args:[0]},undefined,p=>progress.push(p));
  const y=a.request('peaks',{width:12});
  const [first,second]=host.sent.map(s=>s.message);
  assert.deepEqual(first,{effect:'gain',args:[0],op:'effect',seq:1});
  host.emit('message',{seq:first.seq,percent:40});
  host.emit('message',{seq:first.seq,percent:10});
  host.emit('message',{seq:first.seq,percent:101});
  host.emit('message',{seq:second.seq,result:'peaks',error:null});
  host.emit('message',{seq:first.seq,percent:90});
  host.emit('message',{seq:first.seq,result:'clip',error:null});
  host.emit('message',{seq:first.seq,percent:100});
  assert.equal(await y,'peaks');assert.equal(await x,'clip');
  assert.deepEqual(progress,[40,90]);
});
test('Windows file drop and notices preserve legacy message shapes',async()=>{
  const host=fake(),a=P.create(P.webview(host)),file={name:'clip.wav'};
  const task=a.request('drop',{},file);
  assert.deepEqual(host.sent[0],{message:{op:'drop',seq:1},files:[file]});
  a.notify('state',{name:'clip',data:'dirty'});a.notify('release',{keep:['x']});
  a.notify('cancel');a.notify('updateCancel');
  assert.deepEqual(host.sent.slice(1).map(s=>s.message),[{name:'clip',data:'dirty',op:'state'},{keep:['x'],op:'release'},{op:'cancel'},{op:'updateCancel'}]);
  host.emit('message',{seq:1,result:null,error:null});assert.equal(await task,null);
});
test('host error, invalid operations, reserved keys and synchronous send error reject',async()=>{
  const host=fake(),a=P.create(P.webview(host));
  const task=a.request('export');
  host.emit('message',{seq:1,result:null,error:'Cancelled'});
  await assert.rejects(task,/Cancelled/);
  await assert.rejects(a.request('shell'),/Unsupported/);
  await assert.rejects(a.request('open',{seq:9}),/Invalid/);
  await assert.rejects(a.request('open',{op:'export'}),/Invalid/);
  await assert.rejects(a.request('open',{},{}),/only for drop/);
  host.postMessage=()=>{throw new Error('send failure');};
  await assert.rejects(a.request('open'),/send failure/);
});
test('legacy CHECK commands are routed only to WebView2; native release host still gates them',async()=>{
  const host=fake(),a=P.create(P.webview(host));
  const p=a.request('shot',{name:'test'});host.emit('message',{seq:1,result:null});await p;
  a.notify('done',{data:'{}'});assert.equal(host.sent[1].message.op,'done');
  const b=P.create(P.worker(fake()));
  await assert.rejects(b.request('shot'),/Unsupported/);
  assert.throws(()=>b.notify('done'),/Unsupported/);
});
test('worker transport passes File separately and rejects outstanding requests on worker failure',async()=>{
  const host=fake(),a=P.create(P.worker(host)),file={name:'clip.wav'};
  const task=a.request('drop',{},file);
  assert.deepEqual(host.sent[0].message,{message:{op:'drop',seq:1},file});
  host.emit('message',{seq:1,result:'clip'});assert.equal(await task,'clip');
  const pending=a.request('pcm',{parts:[]});
  host.emit('error');await assert.rejects(pending,/worker failed/);
  await assert.rejects(a.request('ready'),/worker failed/);
});
test('Tauri transport invokes one command, handles progress, rejects wrong sequence and ungated file drop',async()=>{
  const calls=[];let emit;
  const a=P.create(P.tauri(async(cmd,{message})=>{
    calls.push({cmd,message});
    if(message.op==='pcm')return {seq:999,result:'bad'};
    if(message.op==='effect'){emit({seq:message.seq,percent:30});return {seq:message.seq,result:'clip'};}
    return {seq:message.seq,result:false};
  },fn=>{emit=fn;}));
  const progress=[];assert.equal(await a.request('effect',{},undefined,p=>progress.push(p)),'clip');
  assert.deepEqual(progress,[30]);assert.equal(calls[0].cmd,'wavecut_request');
  await assert.rejects(a.request('pcm'),/Invalid host reply/);
  await assert.rejects(a.request('drop',{},{}),/host-issued grant/);
  await assert.rejects(a.request('compact'),/Unsupported/);
  assert.equal(calls.length,2);
});
test('absent runtime fails explicitly without network or native actions',async()=>{
  assert.equal(P.webview(undefined),null);
  const a=P.create(P.unavailable());
  a.notify('state',{data:'clean'});a.notify('release',{keep:[]});
  await assert.rejects(a.request('ready'),/not available/);
});
