'use strict';
// The AudioWorklet and the offline renderer share this stateful 48 kHz chain.
// Samples on disk always stay dry until a separate, undoable render completes.
const VocalDSP=(()=>{
  const rate=48000,db=x=>10**(x/20),gainDb=x=>20*Math.log10(Math.max(x,1e-8));
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const fields={
    input:['Input',-18,18,.5,'dB'],cut:['Low cut',40,180,5,'Hz'],
    body:['Body · 160 Hz',-6,6,.5,'dB'],mud:['Low mids · 360 Hz',-8,4,.5,'dB'],
    presence:['Clarity · 3.2 kHz',-5,6,.5,'dB'],air:['Air · 10 kHz',-4,8,.5,'dB'],
    floor:['Expander',-75,-30,1,'dB'],threshold:['Threshold',-38,-6,1,'dB'],
    ratio:['Compression',1,8,.1,':1'],attack:['Attack',1,60,1,'ms'],
    ess:['De-esser',0,100,1,'%'],drive:['Warmth',0,100,1,'%'],
    room:['Reverb',0,40,1,'%'],decay:['Decay',.3,4,.1,'s'],
    echo:['Delay',0,30,1,'%'],time:['Delay time',50,650,5,'ms'],
    repeats:['Feedback',0,60,1,'%'],output:['Output',-15,9,.5,'dB']
  };
  // Original starting points, grouped by performance rather than performer.
  // Input starts at unity. These are tonal choices, not microphone calibration.
  const rows=[
    ['Radio Pop','Pop','Clear and forward with a short plate',80,1,-2,2,2.5,-59,-22,3,12,44,18,12,1.3,6,230,20,1],
    ['Airy Pop','Pop','Bright high end and a wider room',95,-.5,-2,1,4,-62,-23,2.6,16,60,8,18,1.9,7,265,21,1],
    ['Soft Ballad','Pop','Gentle dynamics and a long tail',70,1.5,-1,1,2,-65,-23,2.1,25,28,18,21,2.3,5,340,19,1],
    ['Indie Lead','Pop','Textured mids with a quick reflection',80,0,-1,1.5,.5,-61,-21,2.8,17,35,36,9,1.2,10,105,8,1],
    ['Dance Pop','Pop','Tight peaks with rhythmic repeats',105,-1,-3,2.5,3,-56,-24,4.2,7,55,22,11,1.1,13,250,27,.5],
    ['Close Rap','Rap','Up front, controlled and nearly dry',80,1,-2.5,2.5,1,-54,-23,4.2,6,52,24,3,.6,0,120,0,1],
    ['Warm Hip-Hop','Rap','Solid low mids and soft edges',65,2,-1.5,1,1,-57,-22,3.5,13,39,41,6,.9,4,120,12,.5],
    ['Melodic Rap','Rap','Smooth attack with a trailing echo',90,.5,-2,1.5,3,-60,-24,3.6,9,51,25,15,1.6,12,320,26,1],
    ['Trap Lead','Rap','Bright consonants and a dotted echo',95,-.5,-3,3,2,-53,-25,4.8,5,64,29,7,1,11,375,23,.5],
    ['Velvet R&B','Soul','Round vowels and a soft plate',70,1.5,-1.5,.5,2.5,-64,-24,3.1,18,47,33,17,1.9,7,300,24,.5],
    ['Soul Lead','Soul','Open transients with a warm centre',75,1,-2,1.5,1.5,-61,-20,2.7,26,34,30,13,1.6,4,180,14,1],
    ['Acoustic','Natural','Intimate and lightly controlled',70,.5,-1,1,1.5,-67,-20,1.9,30,28,10,10,1.1,0,180,0,1],
    ['Classical','Natural','Wide dynamics and a natural hall',55,0,-.5,.5,1,-75,-16,1.3,45,19,0,19,2.5,0,180,0,0],
    ['Jazz Club','Natural','Warm, close and mellow',60,2,-1,-.5,.5,-68,-20,2,32,24,28,11,1.3,0,160,0,.5],
    ['Rock Lead','Stage','Midrange bite and dense dynamics',95,0,-2.5,3,1,-55,-24,4,9,48,48,10,1.1,7,135,12,1],
    ['Worship Lead','Stage','Clear words over a spacious tail',85,.5,-2.5,2,2.5,-63,-22,2.7,19,44,12,22,2.6,9,375,27,.5],
    ['Backing Vocals','Stage','Lighter lows to sit behind a lead',130,-2.5,-3,-1,2,-58,-24,3.5,11,52,8,24,2.1,6,250,20,-4],
    ['Podcast','Voice','Even speech with a dry finish',75,1.5,-2,2,1,-52,-24,3.5,8,51,14,0,1,0,180,0,1],
    ['Narration','Voice','Smooth, detailed and unhurried',65,1,-1,1,1,-61,-21,2.3,20,38,9,0,1,0,180,0,.5],
    ['Sermon','Voice','Speech clarity with controlled peaks',95,.5,-3,2.5,1.5,-56,-25,3.8,10,55,11,4,.8,0,180,0,1]
  ];
  const keys=Object.keys(fields);
  function validate(x){
    for(const k of keys){
      const [,lo,hi]=fields[k];
      if(!Number.isFinite(x?.[k])||x[k]<lo||x[k]>hi)throw Error('Invalid vocal setting: '+k);
    }
    return Object.fromEntries(keys.map(k=>[k,x[k]]));
  }
  const presets=rows.map(([name,group,description,...v])=>{
    if(v.length!==keys.length-1)throw Error('Preset length');
    return {name,group,description,settings:validate(Object.fromEntries(keys.map((k,i)=>[k,i?v[i-1]:0])))};
  });
  // Normalized second-order filter coefficients, shared with the EQ plot.
  function coefficients(kind,hz,q=1,dB=0){
    const a=10**(dB/40),w=2*Math.PI*hz/rate,c=Math.cos(w),s=Math.sin(w),alpha=s/(2*q);
    let b;
    if(kind==='highpass')b=[(1+c)/2,-1-c,(1+c)/2,1+alpha,-2*c,1-alpha];
    if(kind==='bell')b=[1+alpha*a,-2*c,1-alpha*a,1+alpha/a,-2*c,1-alpha/a];
    if(kind==='shelf'){
      const t=s*Math.sqrt(2*a),m=a-1,p=a+1;
      b=[a*(p+m*c+t),-2*a*(m+p*c),a*(p+m*c-t),p-m*c+t,2*(m-p*c),p-m*c-t];
    }
    return [b[0]/b[3],b[1]/b[3],b[2]/b[3],b[4]/b[3],b[5]/b[3]];
  }
  const eq=p=>[coefficients('highpass',p.cut,.7071),coefficients('bell',160,.8,p.body),
    coefficients('bell',360,1.1,p.mud),coefficients('bell',3200,.86,p.presence),coefficients('shelf',10000,1,p.air)];
  function response(filters,hz){
    const w=2*Math.PI*hz/rate,c=Math.cos(w),s=Math.sin(w),c2=Math.cos(2*w),s2=Math.sin(2*w);
    const mag=(a,b,d)=>(a+b*c+d*c2)**2+(b*s+d*s2)**2;
    return filters.reduce((sum,[a,b,d,e,f])=>sum+10*Math.log10(mag(a,b,d)/mag(1,e,f)),0);
  }
  class Biquad{
    constructor(c){this.c=c;this.x=this.y=0;}
    tick(x){
      const b=this.c,y=b[0]*x+this.x;
      this.x=b[1]*x-b[3]*y+this.y;this.y=b[2]*x-b[4]*y;return y;
    }
  }
  class Tap{
    constructor(n){this.buf=new Float32Array(n);this.i=0;this.lp=0;}
    read(){this.lp+=.42*(this.buf[this.i]-this.lp);return this.lp;}
    write(x){this.buf[this.i]=x;if(++this.i===this.buf.length)this.i=0;}
  }
  // Four mutually coupled, damped delay lines with different return times.
  class Room{
    constructor(){this.taps=[1499,1723,1999,2137].map(n=>new Tap(n));this.l=this.r=0;}
    change(seconds){for(const t of this.taps)t.gain=10**(-3*t.buf.length/(seconds*rate));}
    tick(l,r){
      const t=this.taps,a=t[0].read(),b=t[1].read(),c=t[2].read(),d=t[3].read();
      t[0].write(.5*(l+(a+b+c+d)*t[0].gain));t[1].write(.5*(r+(a-b+c-d)*t[1].gain));
      t[2].write(.5*(l+(a+b-c-d)*t[2].gain));t[3].write(.5*(-r+(a-b-c+d)*t[3].gain));
      this.l=(a-b+c+d)*.64;this.r=(a+b-c+d)*.64;
    }
  }
  class Channel{
    constructor(p){
      this.filters=eq(p).map(c=>new Biquad(c));this.high=new Biquad(coefficients('highpass',5400,.707));
      this.delay=new Float32Array(rate);this.lp=0;
    }
    tone(x){for(let j=0;j<5;j++)x=this.filters[j].tick(x);return x;}
    echo(i,offset,sample,feedback){
      const d=this.delay[(i+rate-offset)%rate];
      this.lp+=.45*(d-this.lp);this.delay[i]=sample+this.lp*feedback;return this.lp;
    }
  }
  const release=1-Math.exp(-1/(rate*.115)),recover=1-Math.exp(-1/(rate*.085)),ceiling=db(-1.2);
  // Tonal interpretations for a Q2U source. These are original curves, not
  // factory measurements. All models share band centres for smooth morphing.
  const profiles=[
    // id, name, character, bell gains (135, 380, 1650, 3950 Hz), 9.6 kHz shelf, tube, de-ess
    ['sm7b','Shure SM7B','Close, smooth and focused',1.4,.2,.8,-1.1,-2.2,14,31],
    ['u47','Neumann U47','Full lows and a forward midrange',2.1,-1.0,1.7,.3,.5,52,19],
    ['c12','AKG C12','Open highs and a lighter low end',-.9,-1.3,-.6,1.3,3.9,22,36],
    ['251','Telefunken ELA M 251','Silky highs with a full, clear centre',1.1,-1.5,.5,.8,3.1,38,34],
    ['c414','AKG C414','Clean and articulate with extra presence',-.4,-.8,.4,1.9,1.8,4,23],
    ['u67','Neumann U67','Warm mids and softened edges',1.2,.5,.9,-1.7,-.6,47,43],
    ['u87','Neumann U87','Balanced body and detailed mids',.6,-1.2,1.2,1.0,1.6,16,26]
  ].map(([id,name,detail,low,mid,voice,high,shelf,warmth,ess])=>({id,name,detail,low,mid,voice,high,shelf,warmth,ess}));
  const micFields={
    body:['Low richness',-3,3,.5,'dB'],clarity:['Clarity',-3,3,.5,'dB'],air:['Air',-3,3,.5,'dB'],
    warmth:['Tube warmth',0,100,1,'%'],ess:['Sibilance control',0,100,1,'%']
  };
  function model(id='u87'){
    const item=profiles.find(x=>x.id===id);
    if(!item)throw Error('Unknown microphone profile.');
    return {id,enabled:true,amount:100,match:true,body:0,clarity:0,air:0,warmth:item.warmth,ess:item.ess};
  }
  function validateModel(raw){
    if(raw===undefined)return {...model(),enabled:false};
    if(!profiles.some(x=>x.id===raw?.id)||typeof raw.enabled!=='boolean'||typeof raw.match!=='boolean')
      throw Error('Invalid microphone profile.');
    const result={id:raw.id,enabled:raw.enabled,match:raw.match};
    for(const [k,[,lo,hi]] of Object.entries({...micFields,amount:['Intensity',0,100]})){
      if(!Number.isFinite(raw[k])||raw[k]<lo||raw[k]>hi)throw Error('Invalid microphone setting: '+k);
      result[k]=raw[k];
    }
    return result;
  }
  function modelEQ(m){
    const b=profiles.find(x=>x.id===m.id);
    return [coefficients('bell',135,.75,b.low+m.body),coefficients('bell',380,1.0,b.mid),
      coefficients('bell',1650,1.0,b.voice),coefficients('bell',3950,.88,b.high+m.clarity),
      coefficients('shelf',9600,1,b.shelf+m.air)];
  }
  // Approximate static curve only. The level follower and sibilance control are dynamic.
  function displayEQ(p){
    const filters=p.mixEnabled===false?[]:eq(p),m=p.mic;
    const amount=m?.enabled?m.amount*.01:0,shape=amount?modelEQ(m):[];
    const points=filters.length?[p.cut,160,360,3200,10000]:amount?[135,380,1650,3950,9600]:[];
    return {points,at:hz=>response(filters,hz)+amount*response(shape,hz)};
  }
  const approach=(a,b,f)=>Math.abs(b-a)<1e-8?b:a+f*(b-a);
  class MicChannel{
    constructor(shape){
      this.bands=shape.map(c=>new Biquad(c.slice()));
      this.high=new Biquad(coefficients('highpass',6100,.7071));
    }
    tone(x){for(let i=0;i<5;i++)x=this.bands[i].tick(x);return x;}
  }
  class MicStage{
    constructor(m){
      const shape=modelEQ(m);
      this.L=new MicChannel(shape);this.R=new MicChannel(shape);
      this.hf=this.env=this.dryPower=this.wetPower=0;
      this.gain=this.guard=1;
      this.set(m,true);
    }
    set(m,initial=false){
      this.shape=modelEQ(m);this.settings=m;
      this.depth=m.enabled?m.amount/100:0;
      if(initial){this.wet=this.depth;this.sat=m.warmth*.01;this.ess=m.ess*.01;}
    }
    smooth(){
      const m=this.settings;
      this.wet=approach(this.wet,this.depth,.18);
      this.sat=approach(this.sat,m.warmth*.01,.075);
      this.ess=approach(this.ess,m.ess*.01,.075);
      for(let j=0;j<5;j++){
        const b=this.L.bands[j].c;
        for(let k=0;k<5;k++)b[k]=approach(b[k],this.shape[j][k],.07);
        this.R.bands[j].c=b;
      }
      // One bounded stereo correction for both channels. Freeze in silence.
      if(!m.match)this.gain=approach(this.gain,1,.05);
      else if(this.dryPower>1e-7&&this.wetPower>1e-7)
        this.gain=approach(this.gain,clamp(Math.sqrt(this.dryPower/this.wetPower),.63,1.585),.004);
    }
    tick(x,y){
      if(!this.wet){this.l=x;this.r=y;return;}
      let l=this.L.tone(x),r=this.R.tone(y);
      const hl=this.L.high.tick(l),hr=this.R.high.tick(r);
      const hf=Math.max(Math.abs(hl),Math.abs(hr)),level=Math.max(Math.abs(l),Math.abs(r));
      this.hf+=(hf-this.hf)*(hf>this.hf ? .026 : .001);
      this.env+=(level-this.env)*(level>this.env ? .012 : .0007);
      const soften=this.ess*clamp((this.hf-.008)/(this.env+.02)*1.55,0,.88);
      l-=soften*hl;r-=soften*hr;
      // Soft saturation retains unity slope through the zero crossing.
      const drive=3.6*this.sat;
      l/=Math.sqrt(1+drive*l*l);r/=Math.sqrt(1+drive*r*r);
      this.dryPower+=(x*x+y*y-this.dryPower)*.00006;
      this.wetPower+=(l*l+r*r-this.wetPower)*.00006;
      this.l=x+(l*this.gain-x)*this.wet;
      this.r=y+(r*this.gain-y)*this.wet;
    }
    protect(){
      const peak=Math.max(Math.abs(this.l),Math.abs(this.r));
      this.guard=Math.min(1/Math.max(1,peak),this.guard+(1-this.guard)*recover);
      return 1+(this.guard-1)*Math.min(1,10*this.wet);
    }
  }
  class Chain{
    constructor(p){
      validate(p);
      this.l=new Channel(p);this.r=new Channel(p);this.room=new Room();
      this.env=this.hiss=this.reduction=this.position=0;this.trim=this.limiter=this.expander=1;
      this.set(p,true);
    }
    set(raw,first=false){
      const p=this.p=validate(raw);
      const m=validateModel(raw.mic);
      if(first)this.mic=new MicStage(m);
      else this.mic.set(m);
      this.mixTarget=raw.mixEnabled===false?0:1;
      if(first)this.mixDepth=this.mixTarget;
      this.next=eq(p);this.room.change(p.decay);
      this.amount=1-1/p.ratio;this.makeup=db(Math.min(6,Math.max(0,-16-p.threshold)*this.amount*.65));
      this.attack=1-Math.exp(-1/(rate*.001*p.attack));
      this.target=[db(p.input),db(p.output),p.drive*.016,p.room*.01,p.echo*.01,p.repeats*.01,p.ess*.01];
      this.newDelay=p.time*48;
      if(first){this.mix=this.target.slice();this.delay=this.newDelay;}
    }
    smooth(){
      this.mixDepth=approach(this.mixDepth,this.mixTarget,.18);
      if(this.mic.wet||this.mic.depth)this.mic.smooth();
      for(let j=0;j<7;j++)this.mix[j]+=.06*(this.target[j]-this.mix[j]);
      for(let j=0;j<5;j++){
        const b=this.l.filters[j].c;
        for(let k=0;k<5;k++)b[k]+=.06*(this.next[j][k]-b[k]);
        this.r.filters[j].c=b;
      }
      this.delay+=.02*(this.newDelay-this.delay);
    }
    // Process interleaved buffers in place or two planar worklet channels.
    run(a,b,left,right,n,stride=1){
      const m=this.mix,p=this.p,L=this.l,R=this.r;
      for(let j=0;j<n;j++){
        const i=j*stride,k=i+stride-1,t=this.position;
        if((t&31)===0)this.smooth();
        const mic=this.mic;
        mic.tick(a[i],b[k]);
        const guard=this.mixDepth===1?1:mic.protect();
        if(!this.mixDepth&&stride===2){
          left[i]=mic.l*guard;right[k]=mic.r*guard;
          this.position=(t+1)%rate;continue;
        }
        let l=L.tone(mic.l*m[0]),r=R.tone(mic.r*m[0]);
        const highL=L.high.tick(l),highR=R.high.tick(r);
        const hf=Math.max(Math.abs(highL),Math.abs(highR)),peak=Math.max(Math.abs(l),Math.abs(r));
        this.hiss+=(hf-this.hiss)*(hf>this.hiss ? .035 : .00075);
        this.env+=(peak-this.env)*(peak>this.env ? .009 : .00045);
        const ess=m[6]*clamp((this.hiss-.012)/(this.env+.025)*1.8,0,.91);
        l-=highL*ess;r-=highR*ess;
        if((t&15)===0){
          const level=gainDb(this.env),above=level-p.threshold;
          const knee=above < -3?0:above>3?above:(above+3)**2/12;
          this.want=knee*this.amount;
          this.gate=p.floor<=-75?1:db(clamp((level-p.floor)*.85,-18,0));
        }
        this.expander+=(this.gate-this.expander)*(this.gate>this.expander ? .01 : .00014);
        this.reduction+=(this.want-this.reduction)*(this.want>this.reduction?this.attack:release);
        if((t&7)===0)this.trim=db(-this.reduction);
        const g=this.expander*this.trim*this.makeup;
        l*=g;r*=g;
        const drive=m[2],norm=1+.065*drive;
        l=l*norm/Math.sqrt(1+drive*l*l);r=r*norm/Math.sqrt(1+drive*r*r);
        this.room.tick(l,r);
        const delay=Math.round(this.delay);
        l=(l+this.room.l*m[3]+L.echo(t,delay,l,m[5])*m[4])*m[1];
        r=(r+this.room.r*m[3]+R.echo(t,delay,r,m[5])*m[4])*m[1];
        const gain=ceiling/Math.max(ceiling,Math.abs(l),Math.abs(r));
        this.limiter=Math.min(gain,this.limiter+(1-this.limiter)*recover);
        const dry=(1-this.mixDepth)*guard,wet=this.mixDepth*this.limiter;
        left[i]=mic.l*dry+l*wet;right[k]=mic.r*dry+r*wet;
        this.position=(t+1)%rate;
      }
    }
    render(pcm){
      if(!(pcm instanceof Float32Array)||pcm.length%2)throw Error('Expected stereo audio.');
      this.run(pcm,pcm,pcm,pcm,pcm.length/2,2);
      return pcm;
    }
  }
  function suggest(samples){
    let peak=0,loud=0;
    for(let i=0;i<samples.length;i+=19200){
      let power=0;const stop=Math.min(samples.length,i+19200);
      for(let j=i;j<stop;j++){const v=samples[j];power+=v*v;peak=Math.max(peak,Math.abs(v));}
      loud=Math.max(loud,Math.sqrt(power/(stop-i)));
    }
    if(peak<.002||loud<.0003)throw Error('Select a phrase with a louder vocal, then try again.');
    return clamp(Math.round(Math.min(-6-gainDb(peak),-18-gainDb(loud))*2)/2,-18,18);
  }
  return {fields,presets,validate,Chain,eq,response,suggest,profiles,micFields,model,validateModel,displayEQ};
})();
if(typeof module!=='undefined')module.exports=VocalDSP;
if(typeof registerProcessor==='function'){
  registerProcessor('wavecut-vocal',class extends AudioWorkletProcessor{
    constructor(options){
      super();
      this.fx=new VocalDSP.Chain(options.processorOptions);
      this.done=false;
      this.port.onmessage=({data})=>{if(data===null)this.done=true;else this.fx.set(data);};
    }
    process([input],[output]){
      if(this.done)return false;
      const l=input[0],r=input[1]||l;
      if(l)this.fx.run(l,r,output[0],output[1],l.length);
      return true;
    }
  });
}
