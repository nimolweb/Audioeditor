'use strict';
// Compare browser renders with levels measured in the Windows reference job.
// Inputs are produced by the desktop test generator, with the same control values.
const fs=require('node:fs');
module.exports=async function parity(page){
  const base='../src-tauri/target/desktop-check/';
  const requests=JSON.parse(fs.readFileSync(base+'requests.json'));
  const expected=require('./windows-reference.json').cases;
  if(Object.keys(expected).length!==31||Object.keys(requests).length!==31)throw Error('Unexpected reference count');
  const errors=[];
  for(const [key,req] of Object.entries(requests)){
    try{
      const [n,...ref]=expected[key];
      const {frames,levels}=await page.evaluate(async req=>{
        const tone=new Float32Array(192000);
        for(let i=0;i<96000;i++){
          const sample=.25*Math.sin(2*Math.PI*440*i/48000);
          tone[i*2]=sample;tone[i*2+1]=-.5*sample;
        }
        const speech=await rpc('pcm',{parts:segment(parts,120000,216000)});
        const material=[null,speech,tone,new Float32Array(96000)];
        const bytes=new Uint8Array(8*(size(req.parts)+size(req.mix||[])));
        let pos=0;
        for(const p of [...req.parts,...(req.mix||[])]){
          bytes.set(new Uint8Array(material[p.id].buffer,8*(p.start-(p.id===1?120000:0)),p.length*8),pos);
          pos+=p.length*8;
        }
        const samples=await new Promise((resolve,reject)=>{
          const w=new Worker('worker.js');
          w.onmessage=({data})=>{w.terminate();if(data.error)reject(Error(data.error));else resolve(new Float32Array(data.bytes.buffer));};
          w.onerror=e=>{w.terminate();reject(Error(e.message));};
          w.postMessage({message:{op:'effect',effect:req.effect,args:req.args,split:8*size(req.parts)},bytes},[bytes.buffer]);
        });
        const frames=samples.length/2,levels=[];
        for(let side=0;side<2;side++)for(let q=0;q<4;q++){
          let energy=0;
          const lo=Math.floor(q*frames/4),hi=Math.floor((q+1)*frames/4);
          for(let i=lo;i<hi;i++)energy+=samples[2*i+side]**2;
          levels.push(Math.sqrt(energy/(hi-lo)));
        }
        return {frames,levels};
      },req);
      const delta=Math.max(...levels.map((x,i)=>Math.abs(20*Math.log10(Math.max(x,1e-5)/Math.max(ref[i],1e-5)))));
      const ok=frames===n&&delta<=.1;
      console.log(ok?'PASS':'FAIL','reference',key,frames,'max dB',delta.toFixed(6));
      if(!ok)errors.push(key);
    }catch(e){console.log('FAIL reference',key,e.message.slice(0,190));errors.push(key);}
  }
  return errors;
};
