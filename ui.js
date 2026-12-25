'use strict';
const svg=name=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${icons[name]||''}</svg>`;
const transport=[
 ['home','SkipBack','Go to start (Home)'],['back','Rewind','Back 5 seconds'],['play','Play','Play / pause (P)'],['stop','Square','Stop (Space)'],['forward','FastForward','Forward 5 seconds'],['last','SkipForward','Go to end (End)'],['loop','Repeat2','Loop (L)'],['record','','Record (R)']
];
const editing=[
 ['undo','Undo2','Undo (Ctrl+Z)'],['redo','Redo2','Redo (Ctrl+Y)'],null,
 ['cut','Scissors','Cut (Ctrl+X)'],['copy','Copy','Copy (Ctrl+C)'],['paste','Clipboard','Paste (Ctrl+V)'],['trim','Crop','Keep selection (Ctrl+T)'],['delete','Trash2','Delete selection (Del)'],null,
 ['out','ZoomOut','Zoom out (Ctrl+3)'],'slider',['in','ZoomIn','Zoom in (Ctrl+1)'],['fit','Maximize2','Fit entire audio (Ctrl+2)'],['zoomSelection','ScanSearch','Zoom to selection (Ctrl+4)']
];
const menus={
 File:[['multitrack','Multitrack editor'],['new','New session','Ctrl+N'],['open','Open audio or session…','Ctrl+O'],['append','Append file…'],['insert','Insert file at cursor…'],['demo','Open practice clip'],null,['save','Save session as…','Ctrl+Shift+S'],['export','Export audio…','Ctrl+S'],null,['localSave','Save in this browser'],['localOpen','Open browser copy'],['localDelete','Remove browser copy']],
 Edit:[['undo','Undo','Ctrl+Z'],['redo','Redo','Ctrl+Y'],null,['cut','Cut','Ctrl+X'],['copy','Copy','Ctrl+C'],['paste','Paste','Ctrl+V'],['fx-mix','Mix paste…'],['delete','Delete','Del'],['trim','Trim to selection','Ctrl+T'],['fx-mute','Silence selection','Ctrl+M'],['fx-silence','Insert silence…'],null,['fx-swap','Swap stereo channels'],['fx-mono','Convert to dual mono'],['fx-left','Use left channel'],['fx-right','Use right channel']],
 Select:[['all','Select all','Ctrl+A'],['clear','Clear selection','Esc'],['toStart','Cursor to start','Shift+Home'],['toEnd','Cursor to end','Shift+End'],['seek','Cursor position…','Tab']],
 Transport:[['play','Play / pause','P'],['toggle','Play / stop','Space'],['stop','Stop'],['loop','Loop playback','L'],['record','Record','R'],null,['home','Go to start','Home'],['last','Go to end','End']],
 Effects:fxKeys.map(k=>['fx-'+k,effects[k][0]]),
 View:[['classic','Classic theme'],['modern','Modern theme'],null,['autoScroll','Auto-scroll playback'],['ruler','Timeline'],['panel','Effects and history'],['analysis','Frequency and spectrum'],null,['in','Zoom in','Ctrl+1'],['fit','Fit entire audio','Ctrl+2'],['out','Zoom out','Ctrl+3'],['zoomSelection','Zoom to selection','Ctrl+4']],
 Tools:[['audioCheck','Check audio devices…'],['tempo','Tempo tools…'],['tags','Metadata (ID3 tags)…']],
 Help:[['keys','Keyboard shortcuts','?'],['demo','Open practice clip'],['about','About Wavecut']]
};
let noticeTimer,menuActive;
function notice(text){
  $('#notice').textContent=text;$('#notice').hidden=false;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('#notice').hidden=true,3200);
}
function showError(e){
  if(e.message==='Cancelled')return;
  if($('#modal').open){
    let error=$('#dialogError');
    if(error){error.hidden=false;error.textContent=e.message;return;}
  }
  let d=dialog('Couldn’t complete that action','<p id="errorText"></p><div class="buttons row"><button class="primary" data-close>Close</button></div>');
  d.querySelector('#errorText').textContent=e.message||String(e);
}
function buttons(text){return `<div class="row buttons"><button data-close>Cancel</button><button class="primary" id="apply">${text}</button></div>`;}
function dialog(title,html,wide=false){
  const d=$('#modal');
  d.onclose=d.onchange=d.oninput=null;
  d.className=wide?'wide':'';
  d.innerHTML=`<h2>${title}<button data-close title="Close">${svg('X')}</button></h2>${html}<p id="dialogError" hidden></p>`;
  d.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>d.close());
  d.showModal();return d;
}
function confirmDiscard(){
  const d=dialog('Discard changes?','<p>Opening another file will replace the current session. Save it first if you want to keep your edits.</p>'+buttons('Discard changes'));
  return new Promise(resolve=>{d.onclose=()=>resolve(false);$('#apply').onclick=()=>{resolve(true);d.close();};});
}
function paintRange(el){el.style.setProperty('--pct',100*(+el.value-(+el.min||0))/(+el.max-(+el.min||0))+'%');}
function allowed(a){
  if(a==='multitrack'||a==='vocal')return !recording;
  if(a==='url'||a==='updates')return false;
  if(recording)return ['stop','record','finish','cancelRec','volume'].includes(a);
  if(['classic','modern','localOpen','localDelete'].includes(a))return true;
  if(a==='undo')return pointer>0;
  if(a==='redo')return pointer<timeline.length-1;
  if(a==='paste'||a==='fx-mix')return clipboard.length>0;
  if(['cut','copy','trim','delete','clear','zoomSelection','fx-mute'].includes(a))return selected();
  if(['open','new','append','insert','record','demo','keys','audioCheck','tempo','about','volume','effects','history','panel','ruler','analysis','autoScroll','loop','fx-silence','cancel'].includes(a))return true;
  if(a==='out'||a==='fit')return zoom>1;
  if(a==='in')return !!lengthFrames&&zoom<maxZoom();
  if(a==='play')return true;
  return !!lengthFrames;
}
function toolbar(entries){
  return entries.map(item=>{
    if(item==='slider')return '<input type="range" id="zoom" aria-label="Zoom" min="0" max="100" step=".1" value="0">';
    if(!item)return '<span class="divider"></span>';
    let [action,icon,title]=item;
    return `<button data-act="${action}" aria-label="${title}" title="${title}">${icon?svg(icon):'<span class="rec"></span>'}</button>`;
  }).join('');
}
const mounts=new Map();
function applyTheme(classic){
  document.body.classList.toggle('classic',classic);
  const slots={'#meters':'#levelRow','#output':'#levelRow','#transport':'#commandRow','#edit':'#commandRow','#clock':'#timeColumn','#ranges':'#timeColumn','#filename':'#studioFile','#analysis':'#visualRow'};
  for(const [selector,slot] of Object.entries(slots)){
    const node=$(selector);
    if(!mounts.has(selector)){
      const mark=document.createComment(selector);node.before(mark);mounts.set(selector,mark);
    }
    if(classic)$(slot).append(node);else mounts.get(selector).after(node);
  }
  $('aside').hidden=classic;
  $('#meters .scale').innerHTML=(classic?['−∞',...Array.from({length:24},(_,i)=>String(3*i-69))]:['−60','−48','−36','−24','−12','−6','0 dB']).map(x=>'<span>'+x+'</span>').join('');
  $('#analysis h3:last-of-type').title='Frequency level';
  $('#analysis>div+div h3 span').textContent=classic?'Spectrogram':'20 Hz – 20 kHz';
  $('#brand img').src=classic?'logo-blue.svg':'logo.svg';
  localStorage.setItem('wavecut.theme:Audioeditor',classic?'classic':'modern');
}
function update(){
  for(const b of $$('header [data-act],#studio [data-act],.transport [data-act],#edit [data-act],#ranges [data-act],#empty [data-act]'))b.disabled=!allowed(b.dataset.act);
  $('#panelToggle').classList.toggle('active',!$('aside').hidden);
  $('#quickClean').title=selected()?'Apply RNNoise to the selection':'Apply RNNoise to the entire recording';
  $('#empty').hidden=!!lengthFrames||!!recording;
  $('#filename strong').textContent=(docName||'Untitled')+(timeline[pointer]!==saved?' *':'');
  $('#filename strong').title=docName;
  $('#total').textContent=(classicView()?'':'/ ')+time(lengthFrames);
  $('#transport [data-act=play]').innerHTML=svg(running?'Pause':'Play');
  $('#transport [data-act=loop]').classList.toggle('active',loop);
  $('#transport [data-act=record]').classList.toggle('active',!!recording);
  if($('#preview')&&!window.LiveEffects?.active)$('#preview').innerHTML=running?.preview?svg('Square')+'Stop':svg('Play')+'Preview';
  $('#status').textContent=recording?'Recording':running?(running.preview?'Previewing':'Playing'):selected()?'Selection · '+time(end-start):lengthFrames?'Ready · '+time(lengthFrames):'Ready';
  $('#led').style.background=recording?'var(--pink)':'var(--mint)';
  for(const [id,n] of [['start',start],['end',end],['length',end-start]]){
    let input=$('#'+id);input.disabled=!lengthFrames;
    if(document.activeElement!==input)input.value=time(n);
  }
  showPosition();
}
function refresh(){
  update();drawWave();drawOverview();drawAnalysis();
  $('#history').innerHTML='<h3>Session edits</h3>'+timeline.map((step,i)=>`<button data-step="${i}" class="${i===pointer?'active':i>pointer?'future':''}">${svg(i===pointer?'Check':'Clock3')}${step.label}</button>`).join('');
}
function hideMenu(){
  $('#popup').hidden=true;menuActive=null;$$('nav button').forEach(el=>el.classList.remove('on'));
}
function menu(list,x,y,name=null){
  hideMenu();menuActive=name;
  const popup=$('#popup'),checks={loop,autoScroll,ruler,classic:classicView(),modern:!classicView(),panel:!$('aside').hidden,analysis:!$('#analysis').hidden};
  popup.innerHTML=list.map(item=>{
    if(!item)return '<hr>';
    const [a,label,hotkey]=item;
    return `<button data-act="${a}" ${!allowed(a)?'disabled':''}>${label}<kbd>${checks[a]?'✓  ':''}${hotkey||''}</kbd></button>`;
  }).join('');
  popup.hidden=false;popup.style.left=Math.min(innerWidth-popup.offsetWidth-5,x)+'px';popup.style.top=Math.min(innerHeight-popup.offsetHeight-5,y)+'px';
  if(name)$(`nav [data-menu="${name}"]`).classList.add('on');
}
function showMenu(el){
  const box=el.getBoundingClientRect(),key=el.dataset.menu;menu(menus[key],box.left,box.bottom+6,key);
}
function positionDialog(){
  const d=dialog('Cursor position','<label>Time<input id="jumpTime"></label><small>Enter seconds or mm:ss.mmm</small>'+buttons('Go'));
  const t=$('#jumpTime');t.value=time(cursor);t.select();
  $('#apply').onclick=()=>{try{seek(parseTime(t.value),true);d.close();}catch(e){showError(e);}};
}
async function act(a,file){
  if(a==='cancel'){window.VocalStudio?.cancel();window.Multi?.cancel();native.postMessage({op:'cancel'});return;}
  if(busy)return;
  if(recording&&['record','stop','finish'].includes(a))return finishRecording(false);
  if(recording&&a==='cancelRec')return finishRecording(true);
  if(recording&&a!=='volume')return;
  if(a.startsWith('fx-'))return effectDialog(a.slice(3));
  if(a!=='drop'&&a!=='startup'&&!allowed(a))return;
  switch(a){
    case 'classic':case 'modern':applyTheme(a==='classic');break;
    case 'quickClean':return effectDialog('rnnoise',true);
    case 'new':case 'open':case 'demo':case 'drop':case 'startup':return openFile(a,file);
    case 'url':{
      if(timeline[pointer]!==saved&&!(await confirmDiscard()))return;
      const d=dialog('Open from URL','<p>Paste a direct link to an audio file you have permission to edit. Wavecut will download a temporary copy. Web pages and streaming services are unsupported.</p><input type="url" id="address" placeholder="https://…" required maxlength="4096">'+buttons('Open'));
      $('#address').focus();
      $('#apply').onclick=async()=>{
        if(!$('#address').reportValidity())return;
        try{
          const doc=await work('Opening audio…',()=>rpc('url',{data:$('#address').value.trim()}));
          if(doc){d.close();load(doc);}
        }catch(e){showError(e);}
      };
      return;
    }
    case 'append':case 'insert':return openFile('open',null,a);
    case 'vocal':return VocalStudio.open();
    case 'multitrack':return Multi.enter();
    case 'export':stop(false);return exportAudio();
    case 'save':return saveSession();
    case 'record':return startRecording();
    case 'toggle':return running?stop(true):play();
    case 'play':if(!lengthFrames){notice('Open audio or try the practice clip first.');return;}return play();
    case 'stop':return stopButton();
    case 'loop':loop=!loop;if(running){stop(false);await play();}break;
    case 'volume':{
      let v=$('#volume');if(+v.value){v.dataset.old=v.value;v.value=0;}else v.value=v.dataset.old||80;v.oninput();break;
    }
    case 'undo':return jump(pointer-1);
    case 'redo':return jump(pointer+1);
    case 'copy':case 'paste':case 'cut':case 'delete':case 'trim':return edit(a);
    case 'all':start=0;end=lengthFrames;return seek(0);
    case 'clear':start=end=cursor;break;
    case 'toStart':start=0;end=cursor;return seek(0);
    case 'toEnd':start=cursor;end=lengthFrames;break;
    case 'seek':return positionDialog();
    case 'home':return seek(0,true);
    case 'last':return seek(lengthFrames,true);
    case 'forward':case 'back':return seek(cursor+(a==='back'?-1:1)*RATE*5,true);
    case 'in':case 'out':case 'fit':return setZoom(a==='fit'?1:zoom*(a==='in'?2:.5));
    case 'zoomSelection':zoom=Math.min(maxZoom(),lengthFrames/(end-start));origin=Math.min(lengthFrames-span(),start);break;
    case 'ruler':ruler=!ruler;document.documentElement.style.setProperty('--rule',ruler?'31px':'0px');break;
    case 'autoScroll':autoScroll=!autoScroll;break;
    case 'panel':$('aside').hidden=!$('aside').hidden;break;
    case 'analysis':$('#analysis').hidden=!$('#analysis').hidden;break;
    case 'effects':case 'history':
      $('#fxPane').hidden=a!=='effects';$('#history').hidden=a!=='history';
      $$('#tabs button').forEach(b=>b.classList.toggle('active',b.dataset.act===a));break;
    case 'tags':return metadata();
    case 'tempo':return tempoTools();
    case 'audioCheck':return audioCheck();
    case 'keys':return dialog('Keyboard shortcuts',[
      ['Open audio or session','Ctrl + O'],['Export audio','Ctrl + S'],['Save session','Ctrl + Shift + S'],['Play / stop','Space'],['Play / pause','P'],['Record / finish','R'],['Loop playback','L'],['Select all / clear','Ctrl + A / Esc'],['Cut, copy, paste','Ctrl + X, C, V'],['Trim to selection','Ctrl + T'],['Undo / redo','Ctrl + Z / Y'],['Zoom in, fit, out, selection','Ctrl + 1, 2, 3, 4'],['Move the cursor','Tab'],['Seek one second','← / →']
    ].map(([l,k])=>`<div class="pair">${l}<kbd>${k}</kbd></div>`).join(''));
    case 'localSave':case 'localOpen':case 'localDelete':return WavecutWeb.local(a);
    case 'about':{
      const info=await rpc('updateInfo');
      const d=dialog('Wavecut '+info.version,'<p>Local processing only. Two hours requires about 2.8 GB of temporary storage per stereo track. Apply effects to selections of up to 4 min 22 s. RNNoise cleans speech on this computer. Choose Manual noise reduction for the original filter.</p><p>Sessions store your current audio, tags and selection. Undo history lasts until you close the session.</p><p>Uses Xiph RNNoise, FFmpeg WebAssembly, Rubber Band and Lucide icons. Downloads are saved by your browser. Clear site data to remove local copies.</p><p><a style="color:inherit" href="sources.html" target="_blank" rel="noopener">Source and licenses</a></p><div class="buttons row"><button data-close>Close</button></div>');
      
      return d;
    }
  }
  refresh();
}
function dispatch(a,file){act(a,file).catch(showError);}
function main(){
  $$('i[data-i]').forEach(i=>i.outerHTML=svg(i.dataset.i));
  $('nav').innerHTML=Object.keys(menus).map(name=>`<button data-menu="${name}">${name}</button>`).join('');
  $('#transport').innerHTML=toolbar(transport);$('#edit').innerHTML=toolbar(editing);
  applyTheme(localStorage.getItem('wavecut.theme:Audioeditor')!=='modern');
  $('#search').oninput=renderEffects;renderEffects();
  $('#volume').oninput=()=>{
    const el=$('#volume');paintRange(el);
    $('#output span').textContent=el.value+'%';
    $('#output button').innerHTML=svg(+el.value?'Volume2':'VolumeX');
    if(out)out.gain.setTargetAtTime(+el.value/100,ctx.currentTime,.012);
  };
  $('#volume').oninput();
  $('#zoom').oninput=e=>setZoom(maxZoom()**(+e.target.value/100));
  for(let input of $$('#ranges input')){
    input.onfocus=()=>input.select();
    input.onchange=()=>{
      try{
        let f=clamp(parseTime(input.value),0,lengthFrames);
        if(input.id==='start'){start=f;end=Math.max(f,end);}
        if(input.id==='end'){end=f;start=Math.min(f,start);}
        if(input.id==='length')end=Math.min(lengthFrames,start+f);
        seek(start);
      }catch(e){notice(e.message);}
      input.value=time(input.id==='start'?start:input.id==='end'?end:end-start);
    };
  }
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('nav,#popup'))hideMenu();});
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.menu){if(menuActive===b.dataset.menu)hideMenu();else showMenu(b);return;}
    hideMenu();
    if(b.dataset.act)dispatch(b.dataset.act);
    if(b.dataset.step!==undefined)jump(+b.dataset.step);
  });
  $$('nav button').forEach(b=>b.onmouseenter=()=>{if(menuActive)showMenu(b);});
  wave.oncontextmenu=e=>{
    e.preventDefault();menu([...menus.Edit.slice(3,10),null,['all','Select all','Ctrl+A'],['zoomSelection','Zoom to selection']],e.clientX,e.clientY);
  };
  document.onkeydown=e=>{
    const k=e.key.toLowerCase();
    if(busy){if(k==='escape'){e.preventDefault();dispatch('cancel');}return;}
    if($('#modal').open){
      if(k===' '&&$('#tap')&&!e.target.matches('input')){e.preventDefault();$('#tap').click();}
      if(k==='enter'&&e.target.matches('input')&&$('#apply')){e.preventDefault();$('#apply').click();}
      return;
    }
    if(e.target.matches('input:not([type=range]),select')){
      if(k==='enter'||k==='escape')e.target.blur();return;
    }
    if(k==='escape'&&!$('#popup').hidden){hideMenu();return;}
    let action=(e.ctrlKey||e.metaKey)?({n:'new',o:'open',s:e.shiftKey?'save':'export',a:e.shiftKey?'clear':'all',x:'cut',c:'copy',v:'paste',t:'trim',m:'fx-mute',z:e.shiftKey?'redo':'undo',y:'redo',1:'in',2:'fit',3:'out',4:'zoomSelection'})[k]:
      ({' ':recording?'finish':'toggle',p:'play',l:'loop',r:'record',home:e.shiftKey?'toStart':'home',end:e.shiftKey?'toEnd':'last',escape:'clear',delete:'delete',backspace:'delete',tab:'seek','?':'keys'})[k];
    if(!action&&['arrowright','arrowleft'].includes(k)&&!recording&&!e.target.matches('input')){
      e.preventDefault();seek(cursor+(k==='arrowleft'?-1:1)*RATE*(e.shiftKey?.1:1),true);return;
    }
    if(action){e.preventDefault();hideMenu();if(!e.repeat)dispatch(action);}
  };
  document.ondragover=e=>{e.preventDefault();if(!recording&&!busy&&!$('#modal').open)$('#drop').hidden=false;};
  document.ondragleave=e=>{if(!e.relatedTarget)$('#drop').hidden=true;};
  document.ondrop=e=>{
    e.preventDefault();$('#drop').hidden=true;
    if(e.dataTransfer.files.length&&!$('#modal').open){
      if(window.Multi&&(Multi.active||e.dataTransfer.files.length>1))Multi.importFiles([...e.dataTransfer.files]).catch(showError);
      else dispatch('drop',e.dataTransfer.files[0]);
    }
  };
  $('#busy').oncancel=e=>{e.preventDefault();dispatch('cancel');};
  load(null);
  rpc('ready').then(open=>{if(open)dispatch('startup');}).catch(showError);
}
main();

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
