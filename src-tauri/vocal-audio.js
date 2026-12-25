'use strict';
const VocalAudio=(()=>{
  let registered=false,cancelled=false;
  function single(){
    const [a,b]=range(),view=LiveEffects.single(segment(parts,a,b));
    return {name:docName||'New recording',scope:selected()?'Selection':'Single track',voice:view,
      from:a,offset:cursor>=a&&cursor<b?cursor-a:0,groups:[segment(parts,a,b)],canRecord:true,
      commit:results=>replace('Vocal Studio',a,b,results,true)};
  }
  async function apply(target,settings){
    const total=target.groups.reduce((n,g)=>n+size(g),0);
    if(!total)throw Error('Choose a vocal track first.');
    let written=0,writing=false;cancelled=false;
    const check=()=>{if(cancelled)throw Error('Cancelled');};
    return work('Mixing vocals…',async()=>{
      const clips=[];
      try{
        for(const group of target.groups){
          check();const fx=new VocalDSP.Chain(settings),n=size(group);
          await rpc('recStart');writing=true;
          for(let i=0;i<n;i+=RATE){
            check();
            const pcm=floats(await rpc('pcm',{parts:segment(group,i,Math.min(n,i+RATE))}));
            check();fx.render(pcm);
            await rpc('recBlock',{batch:true,data:platform.kind==='worker'?pcm.buffer:base64(pcm.buffer)});
            written+=Math.min(n-i,RATE);
            const bar=$('#busy progress');bar.hidden=false;bar.value=100*written/total;
            $('#busy b').textContent='Mixing vocals · '+Math.round(bar.value)+'%';
            if(i%(RATE*4)===0)await new Promise(done=>setTimeout(done,0));
          }
          check();
          const clip=await rpc('recFinish');writing=false;
          if(clip.length!==n)throw Error('Incomplete vocal render.');
          clips.push(clip);
        }
        check();target.commit(clips);return true;
      }finally{
        if(writing)await rpc('recCancel');
        collect();
      }
    });
  }
  async function engine(){
    await initAudio();
    if(!ctx.audioWorklet)throw Error('Live preview requires a current browser or the desktop app.');
    if(!registered){await ctx.audioWorklet.addModule('vocal-dsp.js');registered=true;}
  }
  function sound(settings,fail){
    const fx=new AudioWorkletNode(ctx,'wavecut-vocal',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:settings});
    const input=ctx.createGain(),dry=ctx.createGain(),wet=ctx.createGain(),bed=ctx.createGain(),listen=ctx.createGain();
    const scope=ctx.createAnalyser();scope.fftSize=2048;scope.smoothingTimeConstant=.74;
    const split=ctx.createChannelSplitter(2),merge=ctx.createChannelMerger(2);
    const faders=[ctx.createGain(),ctx.createGain()];
    input.connect(dry);input.connect(fx);fx.connect(wet);dry.connect(scope);wet.connect(scope);
    scope.connect(split);
    for(let i=0;i<2;i++){split.connect(faders[i],i);faders[i].connect(merge,0,i);}
    merge.connect(listen);listen.connect(out);bed.connect(out);
    fx.onprocessorerror=()=>fail(Error('Vocal processor stopped. Check your audio device.'));
    const sources=new Set(),nodes=[input,dry,wet,fx,scope,split,merge,...faders,listen,bed];
    let timer,stopped=false,origin=0,first=true,live=null;
    function route(original,backing,monitor,levels){
      const volumes=backing&&levels?levels:[1,1];
      for(const [node,value] of [[dry,+original],[wet,+!original],[bed,+backing],[listen,+monitor],[faders[0],volumes[0]],[faders[1],volumes[1]]]){
        if(first)node.gain.value=value;
        else node.gain.setTargetAtTime(value,ctx.currentTime,.009);
      }
      first=false;
    }
    function buffer(pcm){
      const audio=ctx.createBuffer(2,pcm.length/2,RATE),l=audio.getChannelData(0),r=audio.getChannelData(1);
      for(let i=0;i<l.length;i++){l[i]=pcm[2*i];r[i]=pcm[2*i+1];}
      return audio;
    }
    function play(audio,dest,at,loop){
      const s=ctx.createBufferSource();s.buffer=audio;s.loop=loop;s.connect(dest);sources.add(s);
      s.onended=()=>{sources.delete(s);s.disconnect();};s.start(at);
    }
    // The vocal and backing are scheduled against the same clock, including
    // across a loop boundary. Never route monitor or backing into capture.
    function schedule(voice,backing,offset,prepared=null){
      const n=(voice||backing)?.length||0;
      let next=offset,when=0;
      if(!n)return;
      const short=voice&&n<=RATE*2;
      if(short)next=0;
      async function feed(){
        if(stopped)return;
        try{
          if(when<ctx.currentTime+1.2){
            const a=next,b=Math.min(n,a+2*RATE);
            const vocal=voice?buffer(await voice.read(a,b)):null;
            const music=prepared||(backing?buffer(await backing.read(a,b)):null);prepared=null;
            if(stopped)return;
            const at=Math.max(ctx.currentTime+(voice ? .02 : .003),when);
            if(!when)origin=at-a/RATE;
            if(vocal)play(vocal,input,at,!!short);
            if(music)play(music,bed,at,!!short);
            when=at+(b-a)/RATE;next=b%n;
            if(short||(!voice&&b===n))return;
          }
          timer=setTimeout(feed,when>ctx.currentTime+1.2?75:0);
        }catch(e){if(!stopped)fail(e);}
      }
      feed();
    }
    function close(){
      if(stopped)return;
      stopped=true;clearTimeout(timer);
      if(live){try{live.disconnect(input);}catch{}}
      fx.onprocessorerror=null;fx.port.postMessage(null);
      for(const s of sources){try{s.stop();}catch{}s.disconnect();}
      for(const node of nodes)node.disconnect();
    }
    return {scope,route,close,schedule,buffer,update:p=>fx.port.postMessage(p),
      mic(node){live=node;node.connect(input);},
      position:n=>!origin?0:Math.floor(Math.max(0,ctx.currentTime-origin)*RATE)%Math.max(1,n)};
  }
  function plot(canvas,p,stream,original){
    const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(2,devicePixelRatio);
    if(!w||!h)return;
    const W=Math.round(w*d),H=Math.round(h*d);
    if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}
    const g=canvas.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
    const x=f=>Math.log(f/30)/Math.log(600)*w,y=db=>9+(9-db)*(h-34)/18;
    g.font='10px ui-monospace, monospace';g.textAlign='center';
    for(const f of [60,120,250,500,1000,2000,4000,8000,16000]){
      g.fillStyle='#ffffff0c';g.fillRect(x(f),0,1,h-19);
      g.fillStyle='#90a6ad';g.fillText(f<1000?f:f/1000+'k',Math.min(x(f),w-13),h-5);
    }
    for(const db of [-6,0,6]){g.fillStyle=db?'#ffffff0c':'#ffffff22';g.fillRect(0,y(db),w,1);}
    if(stream){
      const a=stream.scope;
      const data=stream.freq??=new Uint8Array(a.frequencyBinCount),pcm=stream.pcm??=new Float32Array(a.fftSize);
      a.getByteFrequencyData(data);a.getFloatTimeDomainData(pcm);
      let peak=0;for(const s of pcm)peak=Math.max(peak,Math.abs(s));
      stream.peak=Math.max(peak,(stream.peak||0)*.92);
      const dB=20*Math.log10(Math.max(1e-6,stream.peak));
      $('#vsPeak').textContent=dB<=-80?'−∞ dB':dB.toFixed(1)+' dB';
      $('#vsMeter').style.width=clamp((dB+60)/60*100,0,100)+'%';
      g.fillStyle='#459eaf55';g.beginPath();g.moveTo(0,h-19);
      for(let i=1;i<data.length&&x(i*RATE/a.fftSize)<w+8;i++)g.lineTo(x(i*RATE/a.fftSize),h-19-data[i]*(h-23)/255);
      g.lineTo(w,h-19);g.closePath();g.fill();
    }
    const filters=VocalDSP.eq(p);
    g.beginPath();
    for(let i=0;i<=w;i+=2)g.lineTo(i,y(original?0:VocalDSP.response(filters,30*600**(i/w))));
    g.strokeStyle=original?'#aabbc0':'#55e7cf';g.lineWidth=2;g.stroke();
    g.lineTo(w,h-19);g.lineTo(0,h-19);g.closePath();
    const grad=g.createLinearGradient(0,0,0,h-18);grad.addColorStop(0,'#30d6bd40');grad.addColorStop(1,'#30d6bd04');
    g.fillStyle=grad;g.fill();
    if(!original)for(const f of [p.cut,160,360,3200,10000]){
      g.fillStyle='#122126';g.beginPath();g.arc(x(f),y(VocalDSP.response(filters,f)),3.5,0,Math.PI*2);g.fill();g.stroke();
    }
  }
  return {engine,sound,single,apply,plot,cancel:()=>{cancelled=true;}};
})();
