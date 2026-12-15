'use strict';
const groups=['Volume & dynamics','Tone & cleanup','Time & space','Transform'];
const effects={
 gain:['Gain','Volume2',0,['Gain (dB)',-36,36,.5,3]],
 normalize:['Normalize','AlignHorizontalJustifyCenter',0,['Peak (dB)',-24,0,.1,-1]],
 fadein:['Fade in','ArrowUpRight',0,['Curve',['Linear','Smooth','Exponential']]],
 fadeout:['Fade out','ArrowDownRight',0,['Curve',['Linear','Smooth','Exponential']]],
 compressor:['Compressor','Shrink',0,['Threshold (dB)',-48,0,1,-18],['Ratio',1,20,.5,4],['Attack (ms)',.1,100,.1,10],['Release (ms)',5,1000,1,150],['Makeup (dB)',0,24,.5,3]],
 limiter:['Hard limiter','Minimize2',0,['Ceiling (dB)',-18,0,.1,-1],['Attack (ms)',.1,80,.1,5],['Release (ms)',1,1000,1,60]],
 rnnoise:['Noise reduction (voice)','Sparkles',1,['Strength (%)',1,100,1,100]],
 denoise:['Manual noise reduction','AudioLines',1,['Reduction (dB)',1,40,1,12],['Noise floor (dB)',-80,-20,1,-48],['Low cut (Hz)',20,300,1,75]],
 trimSilence:['Remove silence','SplitSquareHorizontal',1,['Threshold (dB)',-80,-10,1,-42],['Minimum (ms)',20,4000,10,500],['Keep (ms)',0,1000,10,100]],
 eq10:['Graphic EQ','SlidersHorizontal',1],
 eq20:['Graphic EQ (20 bands)','ChartNoAxesColumn',1],
 parametric:['Paragraphic EQ','ChartSpline',1],
 speed:['Change speed','Gauge',2,['Speed (×)',.25,4,.01,1.1],['Pitch',['Follow speed','Preserve pitch'],1]],
 pitch:['Change pitch','ArrowUpDown',2,['Semitones',-12,12,.1,2]],
 delay:['Delay','Repeat2',2,['Delay (ms)',10,2000,5,280],['Echo (%)',1,90,1,35]],
 reverb:['Reverb','Waves',2,['Decay (s)',.2,6,.1,1.4],['Amount (%)',1,70,1,23]],
 distortion:['Distortion','Activity',2,['Drive (dB)',0,36,1,14],['Output (dB)',-24,0,1,-6]],
 reverse:['Reverse','ArrowRightLeft',3],
 invert:['Invert polarity','FlipHorizontal2',3],
 swap:['Swap stereo channels','ArrowLeftRight',3],
 mono:['Convert to dual mono','Blend',3],
 left:['Use left channel','Headphones',3],
 right:['Use right channel','Headphones',3],
 mute:['Silence selection','VolumeX',3],
 silence:['Insert silence','Plus',3,['Duration (s)',.01,3600,.01,1]],
 mix:['Mix paste','Copy',3,['Clipboard (dB)',-48,12,.5,-6]]
};
const fxKeys=Object.keys(effects).filter(key=>!['left','right','mute','silence','mix'].includes(key));
function renderEffects(){
  let html='',group=-1,q=$('#search').value.trim().toLowerCase();
  for(const key of fxKeys){
    let [name,icon,g]=effects[key];
    if(!(name+' '+groups[g]+(key==='rnnoise'?' rnnoise clean voice':'' )).toLowerCase().includes(q))continue;
    if(g!==group)html+=`<h3>${groups[group=g]}</h3>`;
    html+=`<button data-group="${g}" data-act="fx-${key}">${svg(icon)}${name}${svg('ChevronRight')}</button>`;
  }
  $('#fxList').innerHTML=html||'<p>No matching effects</p>';
}
function eqWidget(key){
  let bands=key==='eq10'?[31,63,125,250,500,1000,2000,4000,8000,16000]:[31,44,63,88,125,177,250,354,500,707,1000,1414,2000,2828,4000,5657,8000,11314,16000,20000];
  return '<canvas id="curve"></canvas><div class="eq">'+bands.map(b=>
    `<label><output>0</output><input aria-label="${b} Hz" class="arg" type="range" min="-18" max="18" value="0">${b>=1000?+(b/1000).toFixed(1)+'k':b}</label>`
  ).join('')+'</div><small>Gain in dB · Band centers in Hz</small>';
}
function drawCurve(){
  let [g,w,h]=canvas($('#curve'));
  const values=$$('.arg').map(el=>+el.value);
  g.strokeStyle='#343b44';
  for(let y=0;y<=h;y+=h/4){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();}
  g.beginPath();g.strokeStyle='#66e7c1';g.lineWidth=2;
  for(let x=0;x<=w;x++){
    let v=0;
    if($('.eq')){
      let pos=x/w*(values.length-1),k=Math.floor(pos);
      v=values[k]+((values[k+1]??values[k])-values[k])*(pos-k);
    }else {
      let f=20*1000**(x/w);
      for(let i=0;i<values.length;i+=3)v+=values[i+1]/(1+((f/values[i]-values[i]/f)*values[i+2])**2);
    }
    g.lineTo(x,h/2-clamp(v,-19,19)*h/40);
  }
  g.stroke();
}
function parameter([name,low,high,step,value]){
  if(Array.isArray(low))return `<label>${name}<select class="arg">${low.map((s,i)=>`<option value="${i}" ${i===high?'selected':''}>${s}</option>`).join('')}</select></label>`;
  let props=`min="${low}" max="${high}" step="${step}" value="${value}"`;
  return `<label class="param"><span>${name}</span><input type="range" ${props}><input aria-label="${name}" type="number" class="arg" ${props}></label>`;
}
async function effectDialog(key,quick=false){
  stop(false);
  if(!lengthFrames&&key!=='silence'){notice('Open audio or record a clip first.');return;}
  let [name,icon,group,...params]=effects[key], [a,b]=range(), mix;
  if(key==='rnnoise'&&quick){
    const clip=await work('Cleaning voice',()=>rpc('effect',{effect:key,args:[100],parts:segment(parts,a,b)}));
    if(clip){replace(name,a,b,[clip],selected());notice('Voice cleaned with RNNoise · Ctrl+Z to undo');}
    return;
  }
  if(key==='silence'){a=b=cursor;}
  if(key==='mix'){
    a=selected()?start:cursor;b=Math.min(lengthFrames,a+size(clipboard));mix=clipboard;
    if(a===b){replace(name,a,b,mix);return;}
  }
  const eq=key==='eq10'||key==='eq20',param=key==='parametric';
  if(param)for(let i of [120,1000,6500])params.push(['Frequency (Hz)',20,20000,1,i],['Gain (dB)',-18,18,.5,0],['Q',.1,10,.1,1]);
  let form=eq?eqWidget(key):(param?'<canvas id="curve"></canvas>':'')+params.map(parameter).join('');
  if(key==='rnnoise')form='<div class="voiceInfo">'+svg('Sparkles')+'<div><b>RNNoise</b><small>Reduces background noise in speech on this computer.</small></div></div>'+form+'<small>Lower the strength to keep more of the original sound. Preview plays up to 10 seconds.</small>';
  const subtitle=key==='silence'?'Insert at '+time(a):(selected()||mix?'Selection':'Entire audio')+' · '+time(b-a);
  const canPreview=key!=='silence'&&key!=='mute';
  const modal=dialog(name,`<p>${subtitle}</p>${form}
    <div class="buttons row">${canPreview?'<button class="outline" id="preview">'+svg('Play')+'Preview</button>':''}<div class="grow"></div><button data-close>Cancel</button><button class="primary" id="apply">Apply</button></div>`,eq);
  const setup=()=>{
    if($('#curve'))drawCurve();
    for(let input of $$('#modal input[type=range]')){
      paintRange(input);
      if(eq)input.previousElementSibling.textContent=input.value;
    }
  };
  setup();
  modal.oninput=e=>{
    stop(false);
    let target=e.target;
    if(target.closest('.param')){
      const [slider,number]=target.parentElement.querySelectorAll('input');
      if(target===slider)number.value=slider.value;else slider.value=number.value;
    }
    setup();
  };
  modal.onclose=()=>{if(running?.preview)stop(false);preview=null;collect();};
  async function process(isPreview){
    if(busy)return;
    if(running) {stop(false);if(isPreview)return;}
    if($$('.arg').some(x=>!x.value||!x.reportValidity()))return;
    const args=$$('.arg').map(el=>+el.value);
    let hi=isPreview?Math.min(b,a+RATE*10):b;
    const request={effect:key,args,parts:segment(parts,a,hi),mix:isPreview&&mix?segment(mix,0,RATE*10):mix};
    let clip=await work(isPreview?'Preparing preview…':key==='rnnoise'?'Cleaning voice':'Applying effect…',()=>rpc('effect',request));
    if(isPreview){preview=clip;collect();await play([clip]);}
    else{
      modal.close();
      if(!docName)docName='Untitled.wav';
      replace(name,a,b,[clip],selected()||key==='silence'||key==='mix');
    }
  }
  if(canPreview)$('#preview').onclick=()=>process(true).catch(showError);
  $('#apply').onclick=()=>process(false).catch(showError);
}
function metadata(){
  let fields={title:'Title',artist:'Artist',album:'Album',date:'Year',genre:'Genre',track:'Track',comment:'Comment'};
  const modal=dialog('Metadata',Object.entries(fields).map(([key,label])=>`<label>${label}<input maxlength="1024" id="tag-${key}"></label>`).join('')+
    '<small>Available tags depend on the exported format.</small>'+buttons('Save tags'));
  for(let key in fields)$('#tag-'+key).value=tags[key]||'';
  $('#apply').onclick=()=>{
    const data=Object.fromEntries(Object.keys(fields).map(k=>[k,$('#tag-'+k).value.trim()]));
    modal.close();commit('Edit metadata',parts,start,end,data);
  };
}
async function saveSession(){
  let file=await work('Saving session…',()=>rpc('save',{parts,name:docName||'Untitled',tags,positions:[start,end,cursor]}));
  if(file){saved=timeline[pointer];syncDirty();notice('Saved '+file);}
}
function exportAudio(){
  const modal=dialog('Export audio',`
    <label>Format<select id="type"><option value="wav">WAV · 16-bit PCM</option><option value="wav24">WAV · 24-bit PCM</option><option value="mp3">MP3</option><option value="flac">FLAC</option><option value="m4a">M4A · AAC</option><option value="ogg">OGG · Vorbis</option><option value="opus">Opus</option></select></label>
    <label>Range<select id="scope"><option value="all">Entire audio</option><option value="part" ${!selected()?'disabled':''}>Selection only</option></select></label>
    <label>Channels<select id="channels"><option value="2">Stereo</option><option value="1">Mono</option></select></label>
    <label>Sample rate<select id="rate"><option value="48000">48,000 Hz</option><option value="44100">44,100 Hz</option><option value="32000">32,000 Hz</option><option value="22050">22,050 Hz</option></select></label>
    <label><span id="bitLabel">Bit rate</span><select id="bitrate">${[64,96,128,160,192,256,320].map(b=>`<option value="${b}" ${b===192?'selected':''}>${b} kbps</option>`).join('')}</select></label>
    <small id="outTime"></small>${buttons('Export')}`);
  const updateForm=()=>{
    let fmt=$('#type').value;
    $('#bitrate').parentElement.hidden=['wav','wav24','flac'].includes(fmt);
    $('#bitLabel').textContent=fmt==='ogg'?'Approx. quality':'Bit rate';
    $('#rate').disabled=fmt==='opus';
    if(fmt==='opus')$('#rate').value='48000';
    $('#outTime').textContent='Duration  '+time($('#scope').value==='all'?lengthFrames:end-start);
  };
  modal.onchange=updateForm;updateForm();
  $('#apply').onclick=async()=>{
    try{
      const partial=$('#scope').value==='part';
      let file=await work('Exporting audio…',()=>rpc('export',{parts:partial?segment(parts,start,end):parts,name:docName||'Audio',tags,format:$('#type').value,rate:+$('#rate').value,channels:+$('#channels').value,bitrate:+$('#bitrate').value}));
      if(file){modal.close();notice('Exported '+file);if(!partial){saved=timeline[pointer];syncDirty();}}
    }catch(e){showError(e);}
  };
}
function tempoTools(){
  let taps=[],interval=null;
  const modal=dialog('Tempo tools',`<p>Tap along with playback to measure the tempo.</p>
    <button id="tap">Tap or press Space</button><div id="taps" class="pair">0 taps</div>
    <label>Beats per minute<input type="number" min="30" max="300" id="bpm" value="120"></label>
    <div class="row buttons"><button id="reset">Reset</button><button id="tempoPlay" class="outline" ${!lengthFrames?'disabled':''}>Play / pause</button><button id="metro" class="primary">Metronome</button></div>`);
  const reset=()=>{taps=[];$('#tap').textContent='Tap or press Space';$('#taps').textContent='0 taps';};
  $('#reset').onclick=reset;
  $('#tap').onclick=()=>{
    let now=performance.now();if(now-taps.at(-1)>3000)reset();taps.push(now);
    let bpm=60000*(taps.length-1)/(now-taps[0]);
    if(taps.length>1){$('#tap').textContent=bpm.toFixed(1)+' BPM';$('#bpm').value=clamp(Math.round(bpm),30,300);}
    $('#taps').textContent=taps.length+' taps';
  };
  $('#tempoPlay').onclick=()=>play().catch(showError);
  function beat(){
    if(!interval)return;
    let click=ctx.createBuffer(1,480,RATE),v=click.getChannelData(0);
    for(let i=0;i<v.length;i++)v[i]=(Math.random()-.5)*Math.exp(-i/60);
    let node=ctx.createBufferSource();node.buffer=click;node.connect(out);node.start();
    interval=setTimeout(beat,60000/clamp(+$('#bpm').value,30,300));
  }
  $('#metro').onclick=async()=>{
    if(interval){clearTimeout(interval);interval=null;$('#metro').textContent='Metronome';}
    else{await initAudio();interval=true;beat();$('#metro').textContent='Stop clicks';}
  };
  modal.onclose=()=>{clearTimeout(interval);interval=null;stop(false);};
}
