'use strict';
const wave=$('#wave'), overview=$('#overview');
const classicView=()=>document.body.classList.contains('classic');
let revision=0,peakRevision=0,analysisRevision=0,drag=null,pan=null;
const maxZoom=()=>Math.max(1,lengthFrames/Math.max(240,wave.clientWidth));
const span=()=>Math.max(1,Math.ceil(lengthFrames/zoom));
const fraction=n=>(n-origin)/span();
// Pointer coordinates include the frame. The audio canvas starts inside it.
const relativeX=(element,x)=>(x-element.getBoundingClientRect().left-element.clientLeft)/element.clientWidth;
const atPoint=x=>clamp(origin+Math.round(relativeX(wave,x)*span()),0,lengthFrames);
function reveal(n){
  if(n<origin||n>origin+span()){
    origin=clamp(n-Math.round(span()*.14),0,Math.max(0,lengthFrames-span()));return true;
  }
  return false;
}
function setZoom(value,pivot=cursor){
  if(!lengthFrames)return;
  let ratio=clamp(fraction(pivot),0,1);
  zoom=clamp(value,1,maxZoom());
  origin=clamp(Math.round(pivot-ratio*span()),0,lengthFrames-span());
  drawWave();showPosition();
}
function canvas(el){
  let w=el.clientWidth,h=el.clientHeight,d=devicePixelRatio;
  let cw=Math.round(w*d),ch=Math.round(h*d);
  if(el.width!==cw||el.height!==ch){el.width=cw;el.height=ch;}
  const c=el.getContext('2d'); c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);
  c.font='11px Consolas';return [c,w,h];
}
function ribbon(){
  let [g,w,h]=canvas($('#ribbon'));
  if(w<1||h<1)return;
  const gradient=g.createLinearGradient(w*.1,0,w*.9,0);
  const colors=classicView()?['#7eb2ff00','#498add','#85c8ff','#94ccff','#819fff','#749bff00']:['#51e7ca00','#45c7b5','#66ffd4','#58dcec','#8a95ff','#8f81fd00'];
  [0,.2,.43,.58,.77,1].forEach((k,i)=>gradient.addColorStop(k,colors[i]));
  g.strokeStyle=gradient;
  for(let i=0;i<46;i++){
    let z=i/45;
    g.globalAlpha=.23+.48*(1-z)**3;
    g.lineWidth=i%9===0?1.2:.7;g.beginPath();
    for(let x=0;x<=w;x+=1.3){
      let t=(x-w/2)/Math.min(w,1040);
      let env=Math.exp(-t*t*43);
      let y=.45+env*(.31*Math.sin(48*t-3*z+1.5)*Math.cos(9*t+z)+.105*Math.sin(72*t+3.4*z)+.075*Math.sin(15*t-z));
      g.lineTo(x,h*y);
    }
    g.stroke();
  }
  g.globalAlpha=1;
}
function plotPeaks(g,w,h,data,top=0,small=false){
  const n=data.length/4;
  for(let side=0;side<(small?1:2);side++){
    let height=small?h:(h-top)/2,y=top+(side+.5)*height;
    const color=g.createLinearGradient(0,y-height/2,0,y+height/2);
    color.addColorStop(0,'#96f6d5');color.addColorStop(.5,side?'#46b7c1':'#42cba7');color.addColorStop(1,'#89eee2');
    g.fillStyle=classicView()?(small?'#739ac6':'#80b7fb'):(small?'#6f9aab':color);
    for(let k=0;k<n;k++){
      const i=k*4+side*2;
      let lo=Math.max(-1,small?Math.min(data[i],data[i+2]):data[i]),hi=Math.min(1,small?Math.max(data[i+1],data[i+3]):data[i+1]);
      g.fillRect(k*w/n,y-hi*height*.47,Math.max(1,w/n),Math.max(.7,(hi-lo)*height*.47));
    }
  }
}
async function drawWave(){
  const generation=++revision;
  const [g,w,h]=canvas($('#plot')),top=ruler?31:0;
  if(!w||!h)return;
  const n=lengthFrames?span():30*RATE;
  const raw=n/RATE*100/w,scale=10**Math.floor(Math.log10(raw));
  const step=scale*[1,2,5,10].find(x=>x*scale>=raw);
  const classic=classicView();
  if(ruler){g.fillStyle=classic?'#383d44':'#171c23';g.fillRect(0,0,w,top);}
  for(let i=Math.ceil(origin/(RATE*step)*5);i<=Math.floor((origin+n)/(RATE*step)*5);i++){
    let t=i*step/5,x=Math.round((t*RATE-origin)/n*w);
    if(i%5===0){
      g.fillStyle=classic?'#ffffff08':lengthFrames?'#202630':'#1a2028';g.fillRect(x,top,1,h-top);
      if(ruler){
        let text=time(t*RATE);if(step>=1)text=text.split('.')[0];
        g.fillStyle=classic?'#bfcbdb':'#8997a9';g.fillText(text,x+6,16);
      }
    }
    if(ruler){g.fillStyle=classic?'#8e99a7':'#3d4653';g.fillRect(x,top-(i%5===0?10:5),1,i%5===0?10:5);}
  }
  if(ruler){g.fillStyle='#303740';g.fillRect(0,top-1,w,1);}
  const button=$('#zoom');
  button.disabled=!lengthFrames;
  button.value=zoom<=1?0:100*Math.log(zoom)/Math.log(maxZoom());paintRange(button);
  let viewport=$('#window');viewport.style.display=lengthFrames?'block':'none';
  if(!lengthFrames){ribbon();return;}
  viewport.style.width=100/zoom+'%';viewport.style.left=origin/lengthFrames*100+'%';
  for(let k=0;k<2;k++){
    let y=top+(h-top)*k/2,height=(h-top)/2;
    g.fillStyle=classic?'#414852':'#29323e';g.fillRect(0,y,w,1);g.fillRect(0,Math.round(y+height/2),w,1);
    g.fillStyle=classic?'#80b7fb':'#909bae';g.fillText(k?'R':'L',9,y+16);
    if(!classic){g.fillStyle='#1d252e';g.fillRect(0,y+height*.25,w,1);g.fillRect(0,y+height*.75,w,1);}
  }
  let data=await rpc('peaks',{parts:segment(parts,origin,origin+span()),width:Math.round(w*devicePixelRatio)});
  if(generation===revision)plotPeaks(g,w,h,floats(data),top);
}
async function drawOverview(){
  const generation=++peakRevision;
  let [g,w,h]=canvas($('#overview canvas'));
  if(!lengthFrames||!w){g.fillStyle='#263039';g.fillRect(0,h/2,w,1);return;}
  let data=await rpc('peaks',{parts,width:w});
  if(generation===peakRevision)plotPeaks(g,w,h,floats(data),0,true);
}
function showPosition(){
  if(recording?.view)return;
  let str=time(cursor);
  $('#pos').textContent=str.split('.')[0];$('#ms').textContent=(classicView()?':':'.')+str.split('.')[1];
  const needle=$('#needle'),mark=$('#selection');
  needle.style.display=lengthFrames&&fraction(cursor)>=0&&fraction(cursor)<=1?'block':'none';
  needle.style.left=clamp(fraction(cursor)*100,0,99.96)+'%';
  mark.style.display=selected()?'block':'none';
  if(selected()){mark.style.left=fraction(start)*100+'%';mark.style.width=(end-start)/span()*100+'%';}
}
wave.onpointerdown=e=>{
  if(!lengthFrames||e.button!==0||busy||recording||e.target.closest('#recbar'))return;
  stop(false);
  const at=atPoint(e.clientX);
  if(e.offsetY<31&&ruler&&e.target.id==='plot'){seek(at,true);return;}
  const dist=n=>Math.abs(n-at)*wave.clientWidth/span();
  let anchor=at;
  if(e.shiftKey)anchor=selected()?start:cursor;
  else if(selected()&&dist(start)<7)anchor=end;
  else if(selected()&&dist(end)<7)anchor=start;
  drag={anchor};wave.setPointerCapture(e.pointerId);
  start=cursor=Math.min(anchor,at);end=Math.max(anchor,at);update();
};
wave.onpointermove=e=>{
  if(!lengthFrames)return;
  const at=atPoint(e.clientX);
  if(!drag){
    wave.style.cursor=selected()&&Math.min(Math.abs(start-at),Math.abs(end-at))*wave.clientWidth/span()<7?'ew-resize':'crosshair';return;
  }
  start=cursor=Math.min(at,drag.anchor);end=Math.max(at,drag.anchor);update();
};
wave.onlostpointercapture=()=>{drag=null;drawAnalysis();};
wave.ondblclick=e=>{if(lengthFrames&&!e.target.closest('button'))act('all');};
wave.onwheel=e=>{
  if(recording)return;
  if(!lengthFrames)return;
  e.preventDefault();
  if(e.shiftKey||e.deltaX) {
    origin=clamp(Math.round(origin+Math.sign(e.deltaX||e.deltaY)*span()*.13),0,lengthFrames-span());
    drawWave();showPosition();
  } else setZoom(zoom*(e.deltaY<0?1.4:1/1.4),atPoint(e.clientX));
};
overview.onpointerdown=e=>{
  if(!lengthFrames)return;
  const x=relativeX(overview,e.clientX)*lengthFrames;
  if(zoom===1){seek(x,true);return;}
  pan=x>=origin&&x<=origin+span()?x-origin:span()/2;
  overview.setPointerCapture(e.pointerId);overview.onpointermove(e);
};
overview.onpointermove=e=>{
  if(pan===null)return;
  origin=clamp(Math.round(relativeX(overview,e.clientX)*lengthFrames-pan),0,lengthFrames-span());
  drawWave();showPosition();
};
overview.onlostpointercapture=()=>pan=null;
function meterReset(){
  $$('.meter em').forEach(el=>el.style.clipPath='inset(0 100% 0 0)');
}
const fftSize=4096;
let lastSpectrum=0;
function monitor(){
  if(performance.now()-lastSpectrum<33)return;
  lastSpectrum=performance.now();
  const samples=new Float32Array(2048);
  $$('.meter em').forEach((el,i)=>{
    meters[i].getFloatTimeDomainData(samples);
    let peak=0;for(const s of samples)peak=Math.max(peak,Math.abs(s));
    const db=20*Math.log10(peak||.00001);
    el.style.clipPath='inset(0 '+clamp(-db/(classicView()?72:60)*100,0,100)+'% 0 0)';
  });
  const freq=new Float32Array(2048);analyser.getFloatFrequencyData(freq);charts(freq,true);
}
// Hann-windowed FFT for the stationary cursor. Playback uses Web Audio's analyser.
function spectrum(samples){
  const real=new Float64Array(fftSize),imag=new Float64Array(fftSize);
  for(let i=0,j=0;i<fftSize;i++){
    real[j]=((samples[2*i]+samples[2*i+1])||0)*.25*(1-Math.cos(2*Math.PI*i/fftSize));
    let bit=fftSize/2;while(j&bit){j^=bit;bit>>=1;}j^=bit;
  }
  for(let n=2;n<=fftSize;n*=2)for(let j=0;j<n/2;j++){
    const a=Math.cos(-2*Math.PI*j/n),b=Math.sin(-2*Math.PI*j/n);
    for(let i=j;i<fftSize;i+=n){
      let k=i+n/2,x=a*real[k]-b*imag[k],y=b*real[k]+a*imag[k];
      real[k]=real[i]-x;imag[k]=imag[i]-y;real[i]+=x;imag[i]+=y;
    }
  }
  return real.slice(0,fftSize/2).map((v,i)=>20*Math.log10(Math.hypot(v,imag[i])/fftSize+.0000001));
}
async function drawAnalysis(){
  const rev=++analysisRevision;
  if(running||recording||$('#analysis').hidden)return;
  if(!lengthFrames){charts(null);return;}
  const a=Math.max(0,Math.min(cursor,lengthFrames-fftSize));
  const width=classicView()?RATE*2:fftSize,from=Math.max(0,Math.min(a-Math.floor(width/2),lengthFrames-width));
  const base=classicView()?from:a;
  const pcm=floats(await rpc('pcm',{parts:segment(parts,base,base+width)}));
  if(rev!==analysisRevision||running||recording)return;
  charts(spectrum(pcm.subarray(2*(a-base))));
  if(classicView())drawSpectrogram(pcm);
}
// Time runs left to right, frequency bottom to top. Each column represents
// a real analysis window. Use the same mapping for live and stopped audio.
const palette=Array.from({length:256},(_,v)=>{
  const stops=[[0,0,0],[0,0,66],[49,0,158],[135,0,238],[245,34,66],[255,157,0],[255,244,109]];
  const idx=Math.min(5,Math.floor(v*6/255)),mix=v*6/255-idx;
  return stops[idx].map((c,i)=>Math.round(c+(stops[idx+1][i]-c)*mix));
});
function heatColumn(image,x,freq){
  const {width,height,data}=image;
  for(let y=0;y<height;y++){
    const bin=t=>Math.min(2047,Math.floor((t/height)**1.55*18000*fftSize/RATE));
    let value=-115;
    for(let j=bin(y);j<=bin(y+1);j++)value=Math.max(value,freq[j]);
    const color=palette[clamp(Math.round((value+110)*2.9),0,255)];
    const i=((height-1-y)*width+x)*4;
    data[i]=color[0];data[i+1]=color[1];data[i+2]=color[2];data[i+3]=255;
  }
}
function drawSpectrogram(pcm,plot=$('#spectrumPlot')){
  const [g,w,h]=canvas(plot);if(!w||!h)return;
  const source=document.createElement('canvas');
  source.width=Math.min(w,144);source.height=h;
  const c=source.getContext('2d'),image=c.createImageData(source.width,h);
  for(let x=0;x<source.width;x++){
    const i=Math.floor(x/Math.max(1,source.width-1)*Math.max(0,pcm.length/2-fftSize));
    heatColumn(image,x,spectrum(pcm.subarray(i*2)));
  }
  c.putImageData(image,0,0);
  g.drawImage(source,0,0,w,h);
}
function classicCharts(freq,live,plot=$('#frequencyPlot'),heat=$('#spectrumPlot')){
  const [g,w,h]=canvas(plot);
  if(!w||!h)return;
  g.fillStyle='#020303';g.fillRect(0,0,w,h);
  if(!freq){canvas(heat);return;}
  const gradient=g.createLinearGradient(0,h,0,0);
  gradient.addColorStop(0,'#ed1615');gradient.addColorStop(.75,'#ff4335');gradient.addColorStop(1,'#ffbf55');
  g.fillStyle=gradient;
  for(let x=0;x<w;x++){
    const bin=i=>Math.min(2047,Math.floor((i/w)**1.32*18000*fftSize/RATE));
    let v=-112;
    for(let k=bin(x);k<=bin(x+1);k++)v=Math.max(v,freq[k]);
    const height=clamp((v+108)/95,0,1)*h;
    g.fillRect(x,h-height,1,height);
  }
  if(!live)return;
  const el=heat;
  if(!el.clientWidth||!el.clientHeight)return;
  if(el.width!==Math.round(el.clientWidth*devicePixelRatio)||el.height!==Math.round(el.clientHeight*devicePixelRatio))canvas(el);
  const c=el.getContext('2d'),step=Math.max(1,Math.round(el.width/60));
  c.save();c.setTransform(1,0,0,1,0,0);
  c.drawImage(el,-step,0);
  const next=c.createImageData(step,el.height);
  for(let i=0;i<step;i++)heatColumn(next,i,freq);
  c.putImageData(next,el.width-step,0);c.restore();
}
function charts(freq,live=false){
  if($('#analysis').hidden)return;
  let peak=freq?freq.indexOf(Math.max(...freq)):0;
  $('#frequency').textContent=peak&&freq[peak]>-99?Math.round(peak*RATE/fftSize)+' Hz':'Hz';
  if(classicView())return classicCharts(freq,live);
  for(const bars of [false,true]){
    const [g,w,h]=canvas($(bars?'#spectrumPlot':'#frequencyPlot'));
    let height=h-18,n=bars?Math.floor(w/6):Math.floor(w/1.8);
    g.font='10px Consolas';
    for(let i=0;i<=4;i++){g.fillStyle='#252d37';g.fillRect(0,Math.floor(height*i/4),w,1);}
    for(const hz of [20,50,100,200,500,1000,2000,5000,10000,20000]){
      let x=Math.round(w*Math.log10(hz/20)/3);
      g.fillStyle='#232b35';g.fillRect(x,0,1,height);
      g.fillStyle='#8592a6';g.textAlign=hz===20?'left':hz===20000?'right':'center';
      g.fillText(hz>=1000?hz/1000+'k':hz,x,h-4);
    }
    const grad=g.createLinearGradient(0,height,0,0);
    grad.addColorStop(0,bars?'#426698':'#3ce8bb0a');grad.addColorStop(1,bars?'#74e4de':'#38e6b495');
    g.fillStyle=grad;g.strokeStyle='#59dfbd';g.lineWidth=1.4;g.beginPath();
    let bin=i=>clamp(Math.round(20*1000**(i/n)*fftSize/RATE),1,2047);
    for(let i=0;i<n;i++){
      let db=-100;
      if(freq)for(let j=bin(i);j<=bin(i+1);j++)db=Math.max(db,freq[j]);
      let y=height*(1-clamp((db+96)/96,0,1));
      if(bars)g.fillRect(i*w/n,Math.min(y,height-2),w/n-2,Math.max(height-y,2));
      else g.lineTo(i*w/n,y);
    }
    if(!bars){g.stroke();g.lineTo(w,height);g.lineTo(0,height);g.fill();}
  }
}
new ResizeObserver(()=>{if(!$('#zoom'))return;drawWave();drawOverview();showPosition();drawAnalysis();}).observe(wave);
