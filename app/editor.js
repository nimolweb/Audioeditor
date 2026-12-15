'use strict';
const $=q=>document.querySelector(q), $$=q=>[...document.querySelectorAll(q)];
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)), RATE=48000;
const native=window.chrome.webview, requests=new Map();
let serial=0;
function rpc(op,data={},file){
  return new Promise((resolve,reject)=>{
    let seq=++serial;
    requests.set(seq,{resolve,reject,label:$('#busy b').textContent});
    const message={op,seq,...data};
    if(file)native.postMessageWithAdditionalObjects(message,[file]);
    else native.postMessage(message);
  });
}
native.addEventListener('message',({data})=>{
  const handler=requests.get(data.seq);
  if(!handler)return;
  if(data.percent!==undefined){
    const bar=$('#busy progress');
    bar.hidden=false;bar.value=data.percent;
    $('#busy b').textContent=handler.label+' '+data.percent+'%';
    return;
  }
  requests.delete(data.seq);
  if(data.error)handler.reject(new Error(data.error));else handler.resolve(data.result);
});
function floats(b64){
  if(Uint8Array.fromBase64)return new Float32Array(Uint8Array.fromBase64(b64).buffer);
  let raw=atob(b64),buf=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)buf[i]=raw.charCodeAt(i);
  return new Float32Array(buf.buffer);
}
function base64(buffer){
  const bytes=new Uint8Array(buffer);
  if(bytes.toBase64)return bytes.toBase64();
  let raw='';
  for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(raw);
}
const size=parts=>parts.reduce((n,p)=>n+p.length,0);
function segment(parts,left,right){
  let offset=0, output=[];
  for(let p of parts){
    let start=Math.max(0,left-offset), end=Math.min(p.length,right-offset);
    if(end>start) output.push({id:p.id,start:p.start+start,length:end-start});
    offset+=p.length;
    if(offset>=right)break;
  }
  return output;
}
let docName='',timeline=[],pointer=-1,saved=null,clipboard=[],parts=[],tags={},lengthFrames=0;
let cursor=0,start=0,end=0,zoom=1,origin=0,loop=false,autoScroll=true,ruler=true;
let running=null,ctx,out,meters=[],analyser,recording=null,busy=false,preview=null;
const selected=()=>end>start, range=()=>selected()?[start,end]:[0,lengthFrames];
function time(frame){
  let t=Math.round(frame*1000/RATE);
  return String(Math.floor(t/60000)).padStart(2,'0')+':'+String(Math.floor(t/1000)%60).padStart(2,'0')+'.'+String(t%1000).padStart(3,'0');
}
function parseTime(value){
  const fields=value.trim().split(':');
  if(!value.trim()||fields.length>3||fields.some(x=>!x.trim()||!Number.isFinite(+x)||+x<0))throw new Error('Enter seconds or minutes:seconds.milliseconds');
  return Math.round(fields.reduce((total,n)=>total*60+Number(n),0)*RATE);
}
function syncDirty(){
  native.postMessage({op:'state',name:docName||null,data:saved===timeline[pointer]?'clean':'dirty'});
}
function collect(){
  const keep=new Set([...clipboard,...timeline.flatMap(h=>h.parts)].map(p=>p.id));
  if(preview)keep.add(preview.id);
  native.postMessage({op:'release',keep:[...keep]});
}
function snapshot(){
  if(pointer>=0)Object.assign(timeline[pointer],{cursor,start,end,zoom,origin});
}
function jump(i){
  if(i<0||i>=timeline.length)return;
  stop(false);snapshot();pointer=i;
  ({parts,tags,cursor,start,end,zoom,origin}=timeline[i]);lengthFrames=size(parts);
  refresh();syncDirty();
}
function commit(label,newParts,from=0,to=0,newTags=tags,fit=false){
  stop(false);snapshot();
  lengthFrames=size(newParts);parts=newParts;tags=newTags;
  start=cursor=clamp(from,0,lengthFrames);end=clamp(to,start,lengthFrames);
  if(fit||!lengthFrames) {zoom=1;origin=0;}
  else {zoom=Math.min(zoom,maxZoom());origin=clamp(origin,0,lengthFrames-span());reveal(cursor);}
  timeline.splice(++pointer);
  timeline.push({label,parts,tags,cursor,start,end,zoom,origin});
  if(timeline.length>81){timeline.shift();pointer--;}
  collect();refresh();syncDirty();
}
function load(doc){
  stop(false);docName=doc?.name||'';
  let pos=doc?.positions||[],n=doc?doc.part.length:0;
  parts=doc?[doc.part]:[];tags=doc?.tags||{};lengthFrames=n;
  start=clamp(+pos[0]||0,0,n);end=clamp(+pos[1]||0,start,n);cursor=clamp(+pos[2]||start,0,n);
  zoom=1;origin=0;pointer=0;
  saved={label:doc?'Opened file':'New session',parts,tags,cursor,start,end,zoom,origin};
  timeline=[saved];collect();refresh();syncDirty();
}
function replace(label,a,b,insert,select=true){
  const next=[...segment(parts,0,a),...insert,...segment(parts,b,lengthFrames)];
  commit(label,next,a,select?a+size(insert):a);
}
async function work(label,job){
  if(busy)return;
  busy=true;stop(false);
  const panel=$('#busy');
  panel.querySelector('b').textContent=label;
  panel.querySelector('progress').hidden=true;
  let t=setTimeout(()=>panel.showModal(),230);
  try{return await job();}
  finally {clearTimeout(t);panel.close();busy=false;}
}
async function openFile(op,file,mode='open'){
  if(mode==='open'&&timeline[pointer]!==saved&&!(await confirmDiscard()))return;
  if(op==='new'){load(null);return;}
  const doc=await work('Opening audio…',()=>rpc(op,{},file));
  if(!doc)return;
  if(mode==='open'||!lengthFrames)load(doc);
  else if(mode==='append')replace('Append audio',lengthFrames,lengthFrames,[doc.part]);
  else replace('Insert audio',selected()?start:cursor,selected()?end:cursor,[doc.part]);
}
function edit(action){
  let a=selected()?start:cursor,b=selected()?end:cursor;
  if(action==='paste'&&clipboard.length){replace('Paste',a,b,clipboard);return;}
  if(!selected())return;
  const clip=segment(parts,a,b);
  if(action==='copy'||action==='cut'){clipboard=clip;update();notice('Copied '+time(b-a));}
  if(action==='cut'||action==='delete')replace(action==='cut'?'Cut':'Delete',a,b,[],false);
  if(action==='trim')commit('Trim to selection',clip,0,0,tags,true);
}
function initAudio(){
  if(!ctx){
    ctx=new AudioContext({sampleRate:RATE});
    out=ctx.createGain();out.gain.value=+$('#volume').value/100;
    out.connect(ctx.destination);
    analyser=ctx.createAnalyser();analyser.fftSize=4096;analyser.smoothingTimeConstant=.75;
    out.connect(analyser);
    const splitter=ctx.createChannelSplitter(2);out.connect(splitter);
    meters=[0,1].map(c=>{let m=ctx.createAnalyser();m.fftSize=2048;splitter.connect(m,c);return m;});
  }
  return ctx.resume();
}
function stop(reset=true){
  const r=running;
  if(!r)return;
  running=null;clearTimeout(r.timer);
  for(const node of r.nodes){try{node.stop();}catch{}node.disconnect();}
  if(!r.preview&&reset)cursor=selected()?start:r.anchor;
  update();meterReset();drawAnalysis();
}
function stopButton(){
  if(running)stop(true);
  else seek(selected()?start:0);
}
function seek(frame,clear=false){
  stop(false);cursor=clamp(Math.round(frame),0,lengthFrames);
  if(clear)start=end=cursor;
  reveal(cursor);update();drawWave();drawAnalysis();
}
async function play(previewParts=null){
  if(running){stop(false);return;}
  if(recording||(!lengthFrames&&!previewParts))return;
  let [a,b]=previewParts?[0,size(previewParts)]:range();
  const anchor=previewParts||cursor<a||cursor>=b? a:cursor;
  const repeat=loop&&!previewParts;
  const r=running={parts:previewParts||parts,preview:!!previewParts,anchor,nodes:new Set(),next:anchor,when:null,timer:null};
  update();
  const schedule=async()=>{
    if(running!==r)return;
    try{
      if(r.when!==null&&r.when>ctx.currentTime+1.25){r.timer=setTimeout(schedule,120);return;}
      if(r.next>=b){if(!repeat)return;r.next=a;}
      const tinyLoop=repeat&&b-a<=RATE*3;
      const lo=tinyLoop?a:r.next,hi=tinyLoop?b:Math.min(b,lo+RATE*3);
      const pcm=floats(await rpc('pcm',{parts:segment(r.parts,lo,hi)}));
      if(running!==r)return;
      const buf=ctx.createBuffer(2,pcm.length/2,RATE),left=buf.getChannelData(0),right=buf.getChannelData(1);
      for(let i=0;i<left.length;i++){left[i]=pcm[i*2];right[i]=pcm[i*2+1];}
      let source=ctx.createBufferSource();source.buffer=buf;source.connect(out);
      source.loop=tinyLoop;
      r.nodes.add(source);
      let at=r.when===null?ctx.currentTime+.025:Math.max(r.when,ctx.currentTime);
      if(r.when===null)r.began=at;
      source.start(at,(r.next-lo)/RATE);
      r.when=at+(hi-r.next)/RATE;r.next=hi;
      source.onended=()=>{r.nodes.delete(source);source.disconnect();if(running===r&&!repeat&&hi===b)stop(true);};
      if(!tinyLoop)r.timer=setTimeout(schedule,10);
    }catch(err){if(running===r){stop(false);showError(err);}}
  };
  function animate(){
    if(running!==r)return;
    if(r.began!==undefined&&!r.preview){
      let n=anchor+Math.round(Math.max(0,ctx.currentTime-r.began)*RATE);
      cursor=repeat?a+(n-a)%(b-a):Math.min(b,n);
      if(autoScroll&&reveal(cursor))drawWave();
      showPosition();
    }
    monitor();requestAnimationFrame(animate);
  }
  try{await initAudio();schedule();animate();}catch(err){stop(false);throw err;}
}
async function startRecording(){
  if(recording)return;
  stop(false);
  await initAudio();
  if(!navigator.mediaDevices)throw new Error('Microphone access is unavailable. Check Windows microphone permissions.');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false,channelCount:{ideal:2}}});
  try{
    if(!window.recModule){await ctx.audioWorklet.addModule('recorder.js');window.recModule=true;}
    const input=ctx.createMediaStreamSource(stream),node=new AudioWorkletNode(ctx,'capture');
    await rpc('recStart');
    const rec=recording={stream,node,input,frames:0,queue:Promise.resolve(),stopping:false};
    node.port.onmessage=({data})=>{
      if(data===null){rec.drained?.();return;}
      rec.frames+=data.byteLength/8;
      rec.queue=rec.queue.then(()=>rpc('recBlock',{data:base64(data)})).catch(e=>{rec.error=e;if(!rec.stopping)finishRecording(true).catch(showError);});
      $('#recbar strong').textContent=time(rec.frames);
    };
    input.connect(node);node.connect(ctx.destination);input.connect(analyser);
    let splitter=ctx.createChannelSplitter(2);input.connect(splitter);meters.forEach((m,i)=>splitter.connect(m,i));
    $('#recbar').hidden=false;$('#recbar strong').textContent='00:00.000';update();
    function tick(){if(recording===rec){monitor();requestAnimationFrame(tick);}}
    tick();
    stream.getAudioTracks()[0].onended=()=>finishRecording(false).catch(showError);
  }catch(e){stream.getTracks().forEach(t=>t.stop());throw e;}
}
async function finishRecording(discard){
  const rec=recording;if(!rec||rec.stopping)return;
  rec.stopping=true;
  await new Promise(resolve=>{rec.drained=resolve;rec.node.port.postMessage('end');setTimeout(resolve,1500);});
  rec.stream.getTracks().forEach(t=>t.stop());rec.input.disconnect();rec.node.disconnect();
  await rec.queue;
  recording=null;$('#recbar').hidden=true;meterReset();update();drawAnalysis();
  if(discard||rec.error||!rec.frames){
    await rpc('recCancel');
    if(rec.error)throw rec.error;
    if(!discard)throw new Error('No microphone audio captured.');
    return;
  }
  let clip=await work('Adding recording…',()=>rpc('recFinish'));
  if(!docName)docName='Recording.wav';
  replace('Record',selected()?start:cursor,selected()?end:cursor,[clip]);
}
