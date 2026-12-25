'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const path=require.resolve('../src-tauri/vocal-dsp.js');
const {fields,presets,Chain,validate,eq,response,suggest}=require(path);
const pop=presets[0].settings;
const signal=()=>{
  const a=new Float32Array(48000*2+30);
  for(let i=0;i<a.length;i+=2999){a[i]=.42;a[i+1]=-.6;}
  return a;
};
test('20 distinct stereo renders with headroom and bounded preset values',()=>{
  const hashes=new Set();
  for(const {settings} of presets){
    assert.deepEqual(settings,validate(settings));
    const a=new Chain(settings).render(signal());
    assert.ok(a.every(v=>Math.abs(v)<=.871));
    hashes.add(crypto.createHash('sha256').update(a).digest('hex'));
  }
  assert.equal(hashes.size,20);assert.equal(new Set(presets.map(p=>p.name)).size,20);
  assert.equal(Object.keys(fields).length,18);
  for(const v of [Infinity,-19,NaN,'2',undefined])assert.throws(()=>validate({...pop,input:v}));
});
test('AudioWorklet blocks match an uninterrupted render, including delay tails',()=>{
  let Processor;
  vm.runInNewContext(fs.readFileSync(path,'utf8'),{
    AudioWorkletProcessor:class{constructor(){this.port={};}},
    registerProcessor:(name,C)=>{assert.equal(name,'wavecut-vocal');Processor=C;}
  });
  const worklet=new Processor({processorOptions:pop}),pcm=signal();
  const rendered=new Chain(pop).render(pcm.slice());
  const l=pcm.filter((_,i)=>!(i%2)),r=pcm.filter((_,i)=>i%2);
  for(let i=0;i<l.length;i+=128){
    const block=[l.subarray(i,i+128),r.subarray(i,i+128)];
    assert.equal(worklet.process([block],[block]),true);
  }
  assert.deepEqual(l,rendered.filter((_,i)=>!(i%2)));assert.deepEqual(r,rendered.filter((_,i)=>i%2));
  worklet.port.onmessage({data:presets[17].settings});
  const mono=new Float32Array(128).fill(.1);
  const out=[new Float32Array(128),new Float32Array(128)];
  assert.ok(worklet.process([[mono]],[out]));assert.ok(out.every(c=>c.every(Number.isFinite)));
  worklet.port.onmessage({data:null});assert.equal(worklet.process([[]],[out]),false);
});
test('Chunk boundaries, stereo isolation, silence and overload protection',()=>{
  const opts={...pop,input:18,output:9,room:0,echo:0};
  const a=signal();for(let i=0;i<a.length;i++)a[i]=i%2?0:10*a[i];
  const b=new Chain(opts).render(a.slice()),fx=new Chain(opts);
  assert.ok(b.every((v,i)=>i%2?v===0:Math.abs(v)<.871));
  for(let i=0;i<a.length;i+=442)fx.render(a.subarray(i,i+442));
  assert.deepEqual(a,b);
  const blank=new Float32Array(4800);
  assert.ok(new Chain(pop).render(blank).every(v=>v===0));
  assert.throws(()=>fx.render(new Float32Array(7)));
});
test('Input estimation avoids boosting silence and compensates for a loud take',()=>{
  assert.throws(()=>suggest(new Float32Array(48000)));
  assert.ok(suggest(new Float32Array(24000).fill(.5))<0);
  assert.ok(suggest(new Float32Array(24000).fill(.04))>0);
  assert.ok(response(eq(pop),30)<-10);assert.ok(response(eq(pop),14000)>1);
});
