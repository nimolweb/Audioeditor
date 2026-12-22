'use strict';
// Integer frame times, stereo float PCM and immutable source slices on both hosts.
const WaveMix=(()=>{
  const MAX=48000*86400, TRACKS=64, CLIPS=2048;
  const extent=tracks=>tracks.reduce((end,t)=>t.clips.reduce((n,c)=>Math.max(n,c.at+sizeOf(c.parts)),end),0);
  const sizeOf=parts=>parts.reduce((n,p)=>n+p.length,0);
  const ok=(v,msg='Damaged or unsupported multitrack project.')=>{if(!v)throw Error(msg);};
  const number=(n,lo,hi)=>Number.isSafeInteger(n)&&n>=lo&&n<=hi;
  const title=s=>typeof s==='string'&&s.length>0&&s.length<=160&&!/[\x00-\x1f]/.test(s);
  function validate(tracks){
    ok(Array.isArray(tracks)&&tracks.length<=TRACKS,'Use up to 64 tracks per project.');
    let count=0;
    for(const t of tracks){
      ok(t&&title(t.name)&&number(t.height,68,640)&&number(t.volume,0,200)&&number(t.pan,-100,100)
        &&typeof t.solo==='boolean'&&typeof t.mute==='boolean'&&Array.isArray(t.clips));
      for(const c of t.clips){
        ok(++count<=CLIPS,'Use up to 2,048 clips per project.');
        ok(c&&number(c.at,0,MAX)&&title(c.name)&&c.parts?.length&&c.at+sizeOf(c.parts)<=MAX);
        for(const p of c.parts)ok(number(p.id,1,4294967295)&&number(p.start,0,MAX)&&number(p.length,1,MAX));
      }
    }
  }
  function pack(tracks,position){
    validate(tracks);
    const parts=[],rows=tracks.map(t=>[t.name,t.height,t.volume,t.pan,t.mute,t.solo,
      t.clips.map(c=>{parts.push(...c.parts);return [c.name,c.at,sizeOf(c.parts)];})]);
    ok(parts.length&&sizeOf(parts)<=MAX,'Add audio first. A project can store up to 24 hours of source clips.');
    // WCV1 permits 64 flat UTF-8 tags. Keep each chunk under 16 KiB even for Khmer.
    const data=JSON.stringify([position,rows]), tags={'wavecut.multitrack':'1'};
    for(let at=0,i=0;at<data.length;i++){
      ok(i<63,'Project metadata is full. Shorten clip names or split this project.');
      let end=Math.min(data.length,at+5200);
      if(/[\ud800-\udbff]/.test(data[end-1]))end--;
      tags['lanes.'+i]=data.slice(at,end);at=end;
    }
    return {parts,tags,positions:[0,0,0],name:'Multitrack.wavecut'};
  }
  function unpack(doc){
    const tags=doc.tags;
    ok(tags?.['wavecut.multitrack']==='1');
    let data='',at=0;
    for(let i=0;i<63&&Object.hasOwn(tags,'lanes.'+i);i++)data+=tags['lanes.'+i];
    let parsed;
    try{parsed=JSON.parse(data);}catch{ok(false);}
    ok(Array.isArray(parsed)&&number(parsed[0],0,MAX)&&Array.isArray(parsed[1])&&parsed[1].length<=TRACKS);
    const tracks=parsed[1].map(row=>{
      ok(Array.isArray(row)&&row.length===7&&Array.isArray(row[6])&&row[6].length<=CLIPS);
      const [name,height,volume,pan,mute,solo,clips]=row;
      return {name,height,volume,pan,mute,solo,clips:clips.map(clip=>{
        ok(Array.isArray(clip)&&clip.length===3);
        const [name,offset,length]=clip;
        ok(number(length,1,doc.part.length-at));
        const part={id:doc.part.id,start:doc.part.start+at,length};at+=length;
        return {name,at:offset,parts:[part]};
      })};
    });
    validate(tracks);ok(at===doc.part.length);
    return {tracks,position:parsed[0]};
  }
  function gains(track,solo){
    const level=track.mute||(solo&&!track.solo)?0:track.volume/100;
    return [level*Math.min(1,1-track.pan/100),level*Math.min(1,1+track.pan/100)];
  }
  // Playback and file export use exactly the same block mixer. Keep silence in gaps.
  async function render(tracks,left,right,read,slice,abort=()=>false,tap=null){
    ok(number(left,0,MAX)&&number(right,left+1,Math.min(MAX,left+48000*3)));
    const pcm=new Float32Array((right-left)*2),solo=tracks.some(t=>t.solo);
    for(const t of tracks){
      const [l,r]=gains(t,solo),monitor=tap?.track===t?tap.samples:null;
      if(!l&&!r&&!monitor)continue;
      for(const c of t.clips){
        const a=Math.max(left,c.at),b=Math.min(right,c.at+sizeOf(c.parts));
        if(a>=b)continue;
        if(abort())throw Error('Cancelled');
        const samples=await read(slice(c.parts,a-c.at,b-c.at));
        ok(samples.length===(b-a)*2,'Audio read was incomplete.');
        for(let i=0,k=(a-left)*2;i<samples.length;i+=2,k+=2){
          if(monitor){monitor[k]+=samples[i];monitor[k+1]+=samples[i+1];}
          pcm[k]+=samples[i]*l;pcm[k+1]+=samples[i+1]*r;
        }
      }
    }
    let peak=0;
    for(let i=0;i<pcm.length;i++){
      const v=pcm[i];peak=Math.max(peak,Math.abs(v));
      pcm[i]=Math.max(-1,Math.min(1,v));
    }
    ok(Number.isFinite(peak),'Invalid sample in mix.');
    return {pcm,peak};
  }
  return {extent,pack,unpack,validate,render,gains,MAX,TRACKS};
})();
if(typeof module!=='undefined')module.exports=WaveMix;
