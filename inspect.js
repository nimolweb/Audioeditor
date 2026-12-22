'use strict';
// A pointer guide is independent of the playhead and never captures input.
const PointerTime=(()=>{
  const guide=document.createElement('div'),tip=document.createElement('output');
  guide.id='pointerLine';tip.id='pointerTime';guide.hidden=tip.hidden=true;
  document.body.append(guide,tip);
  const hide=()=>{guide.hidden=tip.hidden=true;};
  function show(e,box,frame,a,b){
    if(busy||recording||$('#modal').open||e.pointerType==='touch'||e.clientX<box.left||e.clientX>box.right)return hide();
    guide.hidden=tip.hidden=false;
    Object.assign(guide.style,{left:e.clientX+'px',top:box.top+'px',height:(box.bottom-box.top)+'px'});
    tip.textContent=time(frame)+(b>a?'   ·   '+time(a)+' – '+time(b)+'   ·   '+time(b-a):'');
    tip.style.left=clamp(e.clientX+12,6,innerWidth-tip.offsetWidth-6)+'px';
    tip.style.top=clamp(e.clientY-42,5,innerHeight-tip.offsetHeight-5)+'px';
  }
  wave.addEventListener('pointermove',e=>{
    if(lengthFrames&&!window.Multi?.active)show(e,wave.getBoundingClientRect(),atPoint(e.clientX),start,end);
    else hide();
  });
  for(const type of ['pointerleave','pointercancel','wheel'])wave.addEventListener(type,hide);
  window.addEventListener('blur',hide);
  window.addEventListener('resize',hide);
  document.addEventListener('visibilitychange',hide);
  return {show,hide};
})();

function createAnalysis({root,button,getTracks,target,at,playing,render}){
  const panel=document.createElement('div');
  panel.id='mtAnalysis';
  panel.innerHTML='<div class="analysisSource"><label for="mtListen">Analyze</label>'+
    '<select id="mtListen"><option value="mix">Full mix</option><option value="track">Selected track</option></select>'+
    '<span id="mtSourceName"></span></div>'+
    '<div class="analysisChart"><b>Frequency <span id="mtHz">Hz</span></b><canvas id="mtFreq"></canvas></div>'+
    '<div class="analysisChart"><b>Spectrum <span>Spectrogram</span></b><canvas id="mtHeat"></canvas></div>'+
    '<div class="analysisResize" tabindex="0" role="separator" aria-label="Resize analysis panels" aria-orientation="horizontal" aria-valuemin="92" aria-valuemax="320"></div>';
  root.querySelector('#mtScroll').before(panel);
  const pick=$('#mtListen'),grip=panel.querySelector('.analysisResize'),hz=$('#mtHz'),freq=$('#mtFreq'),heat=$('#mtHeat');
  let epoch=0,timer,then=0,drag=null;
  function setHeight(n,save=true){
    n=clamp(Math.round(n),92,320);
    panel.style.height=n+'px';grip.setAttribute('aria-valuenow',n);
    if(save)localStorage.setItem('wavecut.analysis.height',String(n));
  }
  function toggle(visible){
    panel.hidden=!visible;button.setAttribute('aria-pressed',String(visible));
    localStorage.setItem('wavecut.analysis.visible',visible?'1':'0');refresh();
  }
  const selectedTrack=()=>pick.value==='track'?getTracks()[target()]:null;
  function draw(freqs,live){
    const strongest=freqs?freqs.indexOf(Math.max(...freqs)):0;
    hz.textContent=strongest>0&&freqs[strongest]>-99?Math.round(strongest*RATE/fftSize)+' Hz':'Hz';
    classicCharts(freqs,live,freq,heat);
  }
  function refresh(){
    clearTimeout(timer);const key=++epoch;
    if(panel.hidden||root.hidden)return;
    const source=selectedTrack();
    $('#mtSourceName').textContent=pick.value==='mix'?'Master output':source?.name||'No track';
    if(playing()||recording||window.LiveEffects?.active)return;
    if(!getTracks().length)return draw(null,false);
    timer=setTimeout(async()=>{
      const stale=()=>key!==epoch||root.hidden||panel.hidden||!!playing()||!!recording||window.LiveEffects?.active;
      if(stale())return;
      try{
        const t=at(),tracks=source?[{...source,volume:100,pan:0,mute:false,solo:false}]:getTracks();
        const length=WaveMix.extent(tracks);
        if(!length||t>length)return draw(null,false);
        const left=clamp(t-RATE,0,Math.max(0,length-2*RATE)),right=Math.min(length,left+2*RATE);
        const {pcm}=await render(tracks,left,right,stale);
        if(stale())return;
        const offset=clamp(t-left-Math.floor(fftSize/2),0,Math.max(0,pcm.length/2-fftSize));
        draw(spectrum(pcm.subarray(2*offset)),false);drawSpectrogram(pcm,heat);
      }catch(e){if(!stale()&&e.message!=='Cancelled')notice(e.message);}
    },65);
  }
  function live(selectedSamples,forceOutput=false){
    if(panel.hidden||root.hidden||performance.now()-then<33)return;
    then=performance.now();
    if(!forceOutput&&selectedTrack()&&selectedSamples)draw(spectrum(selectedSamples),true);
    else if(analyser){
      const bins=new Float32Array(fftSize/2);analyser.getFloatFrequencyData(bins);draw(bins,true);
    }
  }
  grip.onpointerdown=e=>{
    if(e.button!==0)return;
    drag={y:e.clientY,h:panel.offsetHeight};grip.setPointerCapture(e.pointerId);e.preventDefault();
  };
  grip.onpointermove=e=>{if(drag)setHeight(drag.h+e.clientY-drag.y,false);};
  grip.onlostpointercapture=()=>{drag=null;setHeight(panel.offsetHeight);refresh();};
  grip.ondblclick=()=>{setHeight(126);refresh();};
  grip.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();setHeight(panel.offsetHeight+(e.key==='ArrowUp'?-12:12));refresh();
  };
  pick.onchange=()=>{localStorage.setItem('wavecut.analysis.source',pick.value);refresh();};
  if(localStorage.getItem('wavecut.analysis.source')==='track')pick.value='track';
  setHeight(+localStorage.getItem('wavecut.analysis.height')||126,false);
  toggle(localStorage.getItem('wavecut.analysis.visible')!=='0');
  new ResizeObserver(refresh).observe(panel);
  return {refresh,live,toggle:()=>toggle(panel.hidden),tap:()=>panel.hidden?null:selectedTrack()};
}
