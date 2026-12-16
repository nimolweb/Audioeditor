const test=require('node:test'),assert=require('node:assert/strict');
const mix=require('../src-tauri/mix.js');
const track=(at=0)=>({name:'សាកល្បង',height:175,volume:100,pan:0,mute:false,solo:false,
  clips:[{name:'Clip',at,parts:[{id:1,start:0,length:2}]}]});
const render=async tracks=>mix.render(tracks,0,6,async ([p])=>new Float32Array(p.length*2).fill(.75),
  ([p],a,b)=>[{...p,start:a,length:b-a}]);
test('mix overlaps, silence, clipping, independent volume and stereo pan',async()=>{
  const a=track(1),b=track(2);
  assert.equal(mix.extent([a,b]),4);
  const result=await render([a,b]);assert.equal(result.peak,1.5);
  assert.deepEqual([...result.pcm],[0,0,.75,.75,1,1,.75,.75,0,0,0,0]);
  a.pan=-100;b.pan=100;b.volume=50;
  assert.deepEqual([...(await render([a,b])).pcm],[0,0,.75,0,.75,.375,0,.375,0,0,0,0]);
  a.solo=true;assert.equal((await render([a,b])).pcm[5],0);
  a.mute=true;assert.ok((await render([a,b])).pcm.every(x=>!x));
});
test('WCV1 metadata restores track heights, names, controls and source offsets',()=>{
  const a=track(),b=track(72000);b.height=68;b.solo=true;b.pan=30;
  const bundle=mix.pack([a,b],124);
  const {tracks,position}=mix.unpack({...bundle,part:{id:9,start:0,length:4}});
  assert.equal(position,124);assert.equal(tracks[1].height,68);
  assert.equal(tracks[0].name,'សាកល្បង');assert.equal(tracks[1].clips[0].at,72000);
  assert.deepEqual(tracks[1].clips[0].parts,[{id:9,start:2,length:2}]);
  assert.equal(tracks[1].pan,30);assert.equal(tracks[1].solo,true);
  for(const length of [1,3,5])assert.throws(()=>mix.unpack({...bundle,part:{id:3,start:0,length}}));
  assert.throws(()=>mix.pack([{...a,height:0}],0));
  assert.throws(()=>mix.pack([{...a,volume:-1}],0));
  assert.throws(()=>mix.pack(Array(65).fill(a),0));
});
test('bounded UTF-8 chunks, invalid records, missing audio, cancellation',async()=>{
  const a=track();a.clips=Array(128).fill({...a.clips[0],name:'🎧សួស្តី'.repeat(15)});
  const data=mix.pack([a],0);
  assert.ok(Object.keys(data.tags).length>2);
  for(const s of Object.values(data.tags))assert.ok(Buffer.byteLength(s)<16384);
  assert.equal(mix.unpack({...data,part:{id:5,start:0,length:256}}).tracks[0].clips[122].name,a.clips[0].name);
  await assert.rejects(mix.render([a],0,2,()=>{},()=>{},()=>true),/Cancelled/);
  await assert.rejects(mix.render([a],0,2,()=>[],()=>[]),/incomplete/);
  assert.throws(()=>mix.unpack({tags:{'wavecut.multitrack':'1','lanes.0':'{}'}}));
});
