// Desktop capture owns the microphone until the last audio block is acknowledged.
function closeCapture(rec){
  if(rec.node)rec.node.port.onmessage=rec.node.onprocessorerror=null;
  for(const track of rec.stream?.getTracks()||[]){track.onended=null;track.stop();}
  for(const node of [rec.input,rec.node,rec.splitter])node?.disconnect();
  $('#recbar').hidden=true;
  recording=null;
  rec.view?.close();rec.view=null;
  meterReset();update();drawAnalysis();
}

async function startRecording(deviceId){
  if(recording||busy)return;
  stop(false);
  busy=true;
  const rec={frames:0,queue:Promise.resolve(),pending:0,stopping:false};
  let started=false;
  try{
    await initAudio();
    if(!navigator.mediaDevices?.getUserMedia||!ctx.audioWorklet)
      throw new Error('Microphone recording is unavailable in this webview.');
    rec.stream=await requestMicrophone(undefined,deviceId);
    const track=rec.stream.getAudioTracks()[0];
    if(!window.recModule){await ctx.audioWorklet.addModule('recorder.js');window.recModule=true;}
    rec.input=ctx.createMediaStreamSource(rec.stream);
    rec.node=new AudioWorkletNode(ctx,'capture');
    await rpc('recStart');
    started=true;
    if(!track||track.readyState==='ended')throw new Error('Microphone disconnected.');
    recording=rec;
    rec.view=window.openTakeView?.();
    const fail=error=>{
      rec.error??=error;
      if(!rec.stopping)(rec.vocalFinish?rec.vocalFinish(true):finishRecording(true)).catch(showError);
    };
    rec.node.onprocessorerror=()=>fail(new Error('Microphone processing stopped.'));
    rec.node.port.onmessage=({data})=>{
      if(data===null){rec.drained?.();return;}
      if(rec.error)return;
      if(rec.pending>=256){fail(new Error('Recording stopped because writes could not keep up.'));return;}
      rec.pending++;
      rec.frames+=data.byteLength/8;
      rec.view?.push(data);
      rec.queue=rec.queue.then(()=>rec.error?undefined:rpc('recBlock',{data:base64(data)}))
        .catch(fail).finally(()=>rec.pending--);
      $('#recbar strong').textContent=time(rec.frames);
    };
    rec.input.connect(rec.node);rec.node.connect(ctx.destination);rec.input.connect(analyser);
    rec.splitter=ctx.createChannelSplitter(2);rec.input.connect(rec.splitter);
    meters.forEach((m,i)=>rec.splitter.connect(m,i));
    track.onended=async()=>{
      if(recording===rec&&!rec.stopping)await (rec.vocalFinish?rec.vocalFinish(false):finishRecording(false)).then(()=>{
        if(typeof notice==='function')notice('Microphone disconnected. Review the captured audio before continuing.');
      }).catch(showError);
    };
    $('#recbar').hidden=false;$('#recbar strong').textContent=time(0);update();
    function tick(){if(recording===rec){requestAnimationFrame(tick);monitor();rec.view?.tick();}}
    tick();
  }catch(error){
    closeCapture(rec);
    if(started)await rpc('recCancel');
    if(error.name==='NotAllowedError')throw new Error('Allow Wavecut microphone access in system privacy settings, then retry.');
    throw error;
  }finally{busy=false;}
}

async function finishRecording(discard){
  const rec=recording;
  if(!rec||rec.stopping)return;
  rec.stopping=true;
  if(!discard){
    let timer;
    try{
      await new Promise((resolve,reject)=>{
        rec.drained=resolve;
        timer=setTimeout(()=>reject(new Error('Microphone did not send the final audio block.')),1500);
        rec.node.port.postMessage('end');
      });
    }catch(e){rec.error??=e;}
    finally{clearTimeout(timer);}
  }
  busy=true;
  try{
    closeCapture(rec);
    await rec.queue;
    if(discard||rec.error||!rec.frames){
      await rpc('recCancel');
      if(rec.error)throw rec.error;
      if(!discard)throw new Error('No microphone audio captured.');
      return;
    }
  }finally{busy=false;}
  let clip;
  try{clip=await work('Adding recording…',()=>rpc('recFinish'));}
  catch(error){await rpc('recCancel');throw error;}
  if(!docName)docName='Recording.wav';
  if(rec.vocalFinish)return replace('Dry vocal',lengthFrames,lengthFrames,[clip],true);
  replace('Record',selected()?start:cursor,selected()?end:cursor,[clip]);
}

// Permission prompts can remain unanswered after the user leaves the editor.
// A grant arriving after cancellation must release the device immediately.
async function requestMicrophone(signal,deviceId) {
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone unavailable. Use the desktop app or a secure browser window.');
  let finished=false,timer,cancel;
  const limit=new Promise((_,reject)=>{
    cancel=()=>reject(Error('Microphone check cancelled.'));
    signal?.addEventListener('abort',cancel,{once:true});
    timer=setTimeout(()=>reject(Error('Microphone access timed out. Check permissions and try again.')),30000);
  });
  try{
    const device=navigator.mediaDevices.getUserMedia({audio:{
      ...(deviceId?{deviceId:{exact:deviceId}}:{}),echoCancellation:false,autoGainControl:false,noiseSuppression:false,channelCount:{ideal:2}
    }}).then(stream=>{
      if(finished||signal?.aborted){
        for(const track of stream.getTracks())track.stop();
        throw Error('Microphone check cancelled.');
      }
      return stream;
    });
    return await Promise.race([limit,device]);
  }finally{
    finished=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);
  }
}
