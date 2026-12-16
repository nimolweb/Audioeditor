// Isolated device check. No clipboard, timeline, storage or IPC operations.
function audioCheck(){
  stop(false);
  const modal=dialog('Check audio devices',
    '<p>Start with your volume low. Play a short sound on each side, then check your microphone.</p>'+
    '<div class="pair"><strong>Speakers</strong><div class="row" style="gap:8px">'+
    '<button id="checkLeft" class="outline">Left</button><button id="checkRight" class="outline">Right</button></div></div>'+
    '<div class="pair"><strong>Microphone</strong><button class="primary" id="checkMic">Test for 3 seconds</button></div>'+
    '<meter aria-label="Input peak" min="0" max="60" value="0" id="checkMeter" style="display:block;width:100%;height:18px"></meter>'+
    '<p id="checkStatus" role="status" style="min-height:3em">The microphone starts only when you choose Test.</p>'+
    '<small>Only the signal level is measured. Audio stays on this device and is discarded immediately.</small>'+
    '<div class="buttons row"><button id="checkStop" hidden>Stop test</button><button class="outline" data-close>Done</button></div>');
  const status=$('#checkStatus'),meter=$('#checkMeter'),cancel=$('#checkStop');
  const buttons=[$('#checkLeft'),$('#checkRight'),$('#checkMic')];
  let active=null;
  function finish(task,message){
    if(!task||task!==active)return;
    active=null;
    clearTimeout(task.timer);
    task.controller.abort();
    if(task.node?.port)task.node.port.onmessage=null;
    if(task.node)task.node.onended=task.node.onprocessorerror=null;
    task.node?.disconnect();task.input?.disconnect();
    for(const track of task.stream?.getTracks()||[]){track.onended=null;track.stop();}
    task.context?.close().catch(()=>{});
    buttons.forEach(b=>b.disabled=false);cancel.hidden=true;
    status.textContent=message;
  }
  function live(t){return active===t&&modal.open&&status.isConnected;}
  async function run(side){
    if(active||!modal.open)return;
    const t=active={controller:new AbortController()};
    buttons.forEach(b=>b.disabled=true);cancel.hidden=false;meter.value=0;
    status.textContent='Starting audio…';
    const timeout=(ms,message)=>{
      clearTimeout(t.timer);t.timer=setTimeout(()=>finish(t,message),ms);
    };
    try{
      timeout(5000,'Audio output did not start. Check the selected device and try again.');
      const context=t.context=new AudioContext({sampleRate:48000});
      await context.resume();
      if(!live(t))return;
      if(side<2){
        const name=side?'right':'left';
        const buffer=context.createBuffer(2,19200,48000);
        const channel=buffer.getChannelData(side);
        let smooth=0;
        for(let i=0;i<channel.length;i++){
          smooth=.88*smooth+.12*(Math.random()*2-1);
          channel[i]=smooth*.25*Math.min(1,i/960,(channel.length-1-i)/960);
        }
        status.textContent='Playing on the '+name+'…';
        const node=t.node=context.createBufferSource();
        node.buffer=buffer;node.connect(context.destination);
        node.onended=()=>finish(t,'Did you hear the '+name+' side? If not, check volume and your system output.');
        node.start();return;
      }
      if(!context.audioWorklet)throw Error('This window does not support microphone capture.');
      status.textContent='Allow microphone access, then speak normally.';
      timeout(32000,'Permission timed out. Choose Test to try again.');
      const stream=await requestMicrophone(t.controller.signal);
      if(!live(t)){stream.getTracks().forEach(track=>track.stop());return;}
      t.stream=stream;
      const track=stream.getAudioTracks()[0];
      if(!track||track.readyState==='ended')throw Error('No microphone is connected.');
      track.onended=()=>finish(t,'Microphone disconnected. Reconnect it and try again.');
      timeout(6000,'No audio arrived. Check your microphone and try again.');
      await context.audioWorklet.addModule('recorder.js');
      if(!live(t))return;
      const input=t.input=context.createMediaStreamSource(stream);
      const node=t.node=new AudioWorkletNode(context,'capture');
      let peak=0,frames=0;
      node.onprocessorerror=()=>finish(t,'Audio processing stopped. Please retry.');
      node.port.onmessage=({data})=>{
        if(!live(t)||!data)return;
        const block=new Float32Array(data);
        let value=0;
        for(const sample of block)value=Math.max(value,Math.abs(sample));
        frames+=block.length/2;peak=Math.max(peak,value);
        meter.value=60+20*Math.log10(Math.max(value,.001));
        if(frames>=context.sampleRate*3){
          meter.value=60+20*Math.log10(Math.max(peak,.001));
          const result=peak<.003?'Very quiet. Check the input and try speaking closer.':
            peak>=.99?'Signal is clipping. Lower the input volume.':'Signal detected. Peak '+(20*Math.log10(peak)).toFixed(1)+' dBFS.';
          status.dataset.result=peak<.003?'quiet':peak>=.99?'high':'signal';
          finish(t,result+' Microphone off.');
        }
      };
      status.textContent='Listening for 3 seconds. Speak normally.';
      input.connect(node);node.connect(context.destination); // Capture produces silence.
    }catch(e){
      const reason={NotAllowedError:'Microphone permission denied. Allow access in privacy settings and retry.',
        NotFoundError:'No microphone found. Connect an input and try again.',
        NotReadableError:'Microphone busy or unavailable. Close other recording apps and retry.'};
      finish(t,reason[e.name]||e.message||'Audio check failed.');
    }
  }
  buttons.forEach((b,i)=>b.onclick=()=>{delete status.dataset.result;run(i);});
  const stopTest=()=>{meter.value=0;finish(active,'Check stopped. Microphone off.');};
  cancel.onclick=stopTest;
  const hidden=()=>{if(document.hidden)stopTest();};
  document.addEventListener('visibilitychange',hidden);
  window.addEventListener('pagehide',stopTest);
  modal.addEventListener('close',()=>{
    stopTest();
    document.removeEventListener('visibilitychange',hidden);
    window.removeEventListener('pagehide',stopTest);
  },{once:true});
}
