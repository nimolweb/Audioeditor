'use strict';
// Read the same effect controls as the bundled frontend. Generate local test
// inputs only. IDs refer to the practice speech, a calibration signal and silence.
const fs = require('node:fs');
const effects = require('node:vm').runInNewContext(
  fs.readFileSync('frontend/effects.js','utf8')+'\neffects'
);
const dir='target/desktop-check';
fs.mkdirSync(dir,{recursive:true});
const tone=Buffer.alloc(96000*8);
for(let i=0;i<96000;i++){
  const x=0.25*Math.sin(2*Math.PI*440*i/48000);
  tone.writeFloatLE(x,i*8);
  tone.writeFloatLE(-0.5*x,i*8+4);
}
fs.writeFileSync(dir+'/calibration.pcm',tone);
const part=(id,start,length)=>({id,start,length});
const speech=[part(1,120000,47999),part(1,167999,48001)];
const cases={};
for (const [effect,[,,, ...params]] of Object.entries(effects)) {
  let args=params.map(p=>Array.isArray(p[1])?p[2]||0:p[4]);
  let parts=speech;
  if(effect==='eq10'||effect==='eq20')args=Array.from({length:Number(effect.slice(2))},(_,i)=>[0,2,-3,1][i%4]);
  if(effect==='parametric')args=[120,3,0.8,1000,-5,1.5,6500,4,1];
  if(['pitch','speed','invert','swap','mono','left','right','reverse'].includes(effect))
    parts=[part(2,0,48001),part(2,48001,47999)];
  if(effect==='silence')parts=[];
  if(effect==='trimSilence')parts=[part(2,0,24000),part(3,0,48000),part(2,24000,24000)];
  const msg={op:'effect',effect,args,parts};
  if(effect==='mix')msg.mix=[part(2,0,96000)];
  cases[effect]=msg;
  if(effect==='speed')cases.speedFollow={...msg,args:[args[0],0]};
  if(effect==='fadein'||effect==='fadeout'){
    for(const curve of [1,2])cases[effect+curve]={...msg,args:[curve]};
  }
}
if(Object.keys(effects).length!==26||Object.keys(cases).length!==31)throw Error('Review effect coverage');
fs.writeFileSync(dir+'/requests.json',JSON.stringify(cases));
