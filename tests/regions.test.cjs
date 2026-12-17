'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../src-tauri/regions.js'),mix=require('../src-tauri/mix.js');
const part=(id,start,length)=>({id,start,length});
const clip=(at,...parts)=>({name:'Voice',at,parts});
const clips=[clip(1,part(1,8,3),part(2,5,4)),clip(11,part(3,0,7))];
test('exact half-open edges across several sources',()=>{
  assert.deepEqual(R.copy(clips,3,7),{length:4,clips:[clip(0,part(1,10,1),part(2,5,3))]});
  assert.deepEqual(R.copy(clips,8,11),{length:3,clips:[]});
  assert.deepEqual(R.splice(clips,0,18),[]);
  assert.deepEqual(R.splice(clips,3,13),[clip(1,part(1,8,2)),clip(3,part(3,2,5))]);
});
const flatten=rows=>{
  const data=[];
  for(const c of rows){
    let i=c.at;
    for(const p of c.parts)for(let j=0;j<p.length;j++,i++)data.push([i,p.id,p.start+j].join('/'));
  }
  return data.sort();
};
test('every cut and paste restores source frames including gaps and overlaps',()=>{
  const rows=clips.concat(clip(4,part(4,17,8))),backup=structuredClone(rows);
  for(let a=0;a<18;a++)for(let b=a+1;b<=19;b++){
    const cut=R.splice(rows,a,b),insert=R.copy(rows,a,b);
    assert.deepEqual(flatten(R.splice(cut,a,a,insert)),flatten(rows));
  }
  assert.deepEqual(rows,backup);
});
test('silence replacement leaves later timing and the other track intact',async()=>{
  const other={clips},sel=R.copy(clips,2,5);
  const result=await R.process(sel.clips,async parts=>part(99,0,parts.reduce((n,p)=>n+p.length,0)));
  const out=R.splice(clips,2,5,R.rendered(sel,result));
  assert.deepEqual(out[1],clip(2,part(99,0,3)));
  assert.deepEqual(out.at(-1),other.clips.at(-1));assert.equal(other.clips.length,2);
});
test('duration change preserves trailing gap and updates later offsets',()=>{
  const sel=R.copy(clips,4,10),result=R.rendered(sel,[clip(0,part(20,0,2))]);
  assert.equal(result.length,4);
  assert.equal(R.splice(clips,4,10,result).at(-1).at,9);
});
test('selected-track spectral input is pre-fader and never leaks to output',async()=>{
  const t={mute:true,pan:100,volume:0,clips:[clip(1,part(1,0,2))]};
  const tap={track:t,samples:new Float32Array(8)};
  const audio=await mix.render([t],0,4,async()=>new Float32Array([.5,-.25,.75,1]),p=>p,()=>false,tap);
  assert.deepEqual(Array.from(tap.samples),[0,0,.5,-.25,.75,1,0,0]);
  assert.equal(audio.peak,0);assert.equal(audio.pcm.some(Boolean),false);
});
