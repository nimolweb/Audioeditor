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

const {profiles,model,validateModel,displayEQ}=require(path);
const render=(opts,a)=>new Chain(opts).render(a.slice());
function samples(n=26400){
  const pcm=new Float32Array(2*n);
  let seed=389,low=0;
  for(let i=0;i<pcm.length;i+=2){
    seed=Math.imul(1664525,seed)+1013904223|0;
    const s=seed/2147483648;low=low*.945+s*.055;
    pcm[i]=.75*low+.025*s;pcm[i+1]=-.5*pcm[i];
  }
  return pcm;
}
test('Seven independent mic profiles and 140 unique mic and vocal combinations',()=>{
  assert.deepEqual(profiles.map(p=>p.id),['sm7b','u47','c12','251','c414','u67','u87']);
  const a=samples(9216),outputs=new Set();
  for(const {id} of profiles){
    const mic=model(id);
    assert.deepEqual(validateModel(mic),mic);
    const alone=render({...pop,mic,mixEnabled:false},a);
    assert.notDeepEqual(alone,a);
    assert.deepEqual(alone,render({...presets[17].settings,mic,mixEnabled:false},a));
    for(const {settings} of presets){
      const b=render({...settings,mic},a);
      assert.ok(b.every(v=>Math.abs(v)<.871));
      outputs.add(crypto.createHash('sha256').update(b).digest('hex'));
    }
  }
  assert.equal(outputs.size,140);
});
test('Original Q2U, bypass and zero intensity exactly reproduce their reference',()=>{
  const a=samples();a[0]=1;a[1]=-1;
  const voice=render(pop,a);
  for(const mic of [undefined,{...model(),enabled:false},{...model('251'),amount:0}]){
    assert.deepEqual(render({...pop,mic,mixEnabled:false},a),a);
    assert.deepEqual(render({...pop,mic},a),voice);
    assert.equal(displayEQ({...pop,mic,mixEnabled:false}).at(200),0);
  }
  assert.ok(displayEQ({...pop,mic:model('c12'),mixEnabled:false}).at(16000)>2);
  assert.ok(displayEQ({...pop,mic:model('sm7b'),mixEnabled:false}).at(16000)<-1);
  for(const bad of [{amount:-1},{id:'fake'},{body:4},{ess:NaN},{air:Infinity},{match:'true'}]){
    assert.throws(()=>new Chain({...pop,mic:{...model(),...bad}}));
  }
});
test('Amount, level match and five mic controls are active without the vocal mixer',()=>{
  const a=samples(52000),mic=model('sm7b'),base={...pop,mic,mixEnabled:false};
  const ref=render(base,a),bypass=render({...base,mic:{...mic,match:false}},a);
  const rms=b=>Math.sqrt(b.slice(-30000).reduce((s,v)=>s+v*v,0)/30000);
  assert.ok(Math.abs(rms(ref)-rms(a))<Math.abs(rms(bypass)-rms(a)));
  for(const tweak of [{body:3},{clarity:-2},{air:3},{warmth:90},{ess:100},{amount:45},{match:false}]){
    assert.notDeepEqual(ref,render({...base,mic:{...mic,...tweak}},a));
  }
  const manual={...base,mic:{...mic,body:3,clarity:3,air:3,warmth:0,ess:0}};
  assert.ok(render(manual,signal().map(v=>v*9)).every(x=>Math.abs(x)<=1));
  assert.ok(render(base,new Float32Array(1000)).every(x=>x===0));
});
test('Mic and vocal renders preserve stereo samples across worklet and disk boundaries',()=>{
  const a=samples(50511),params={...presets[15].settings,mic:{...model('251'),amount:71}};
  const b=render(params,a),c=a.slice(),disk=new Chain(params),live=new Chain(params);
  disk.render(c.subarray(0,96000));disk.render(c.subarray(96000));assert.deepEqual(b,c);
  const l=a.filter((_,i)=>!(i%2)),r=a.filter((_,i)=>i%2);
  for(let i=0;i<l.length;i+=128){
    const L=l.subarray(i,i+128),R=r.subarray(i,i+128);
    live.run(L,R,L,R,L.length);
  }
  assert.deepEqual(l,b.filter((_,i)=>!(i%2)));assert.deepEqual(r,b.filter((_,i)=>i%2));
  const switched={...params,mixEnabled:false};
  for(const p of profiles){
    live.set({...switched,mic:model(p.id)});
    assert.ok(live.render(a.slice(0,2000)).every(v=>Number.isFinite(v)&&Math.abs(v)<=1));
  }
  live.set({...switched,mic:{...model(),enabled:false}});
  assert.deepEqual(live.render(a.slice()).slice(-9600),a.slice(-9600));
});
