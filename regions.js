'use strict';
// All intervals are half open, in 48 kHz frames. Keep each source reference
// immutable, including when the two edges land in different source slices.
const Regions=(()=>{
  const length=c=>c.parts.reduce((n,p)=>n+p.length,0);
  const end=c=>c.at+length(c);
  function slice(c,a,b,shift=0){
    const left=Math.max(a,c.at),right=Math.min(b,end(c));
    if(left>=right)return null;
    const parts=[];
    let offset=c.at;
    for(const p of c.parts){
      const lo=Math.max(left,offset),hi=Math.min(right,offset+p.length);
      if(hi>lo)parts.push({id:p.id,start:p.start+lo-offset,length:hi-lo});
      offset+=p.length;
      if(offset>=right)break;
    }
    return {...c,at:left+shift,parts};
  }
  const inside=(clips,a,b)=>clips.map(c=>slice(c,a,b,-a)).filter(Boolean);
  function copy(clips,a,b){
    return {clips:inside(clips,a,b),length:b-a};
  }
  // Shift every later fragment by the same amount so internal gaps and
  // overlapping clips survive cutting, replacing and pasting.
  function splice(clips,a,b,insert={length:0,clips:[]}){
    const left=[],right=[];
    for(const c of clips){
      const l=slice(c,0,a),r=slice(c,b,Infinity,insert.length-(b-a));
      if(l)left.push(l);
      if(r)right.push(r);
    }
    return [...left,...insert.clips.map(c=>({...c,at:c.at+a})),...right];
  }
  async function process(clips,apply){
    const out=[];
    for(const c of clips){
      const part=await apply(c.parts);
      out.push({...c,parts:[part]});
    }
    return out;
  }
  // Effects on a selection keep gaps. If speed or trim changes the length,
  // move following material only on this track. Preserve any trailing silence.
  function rendered(before,clips){
    const extent=rows=>rows.reduce((n,c)=>Math.max(n,end(c)),0);
    return {clips,length:before.length-extent(before.clips)+extent(clips)};
  }
  return {slice,end,inside,copy,splice,process,rendered};
})();
if(typeof module!=='undefined')module.exports=Regions;
