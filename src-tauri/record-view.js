'use strict';
// Only store stereo extrema for the display. Never keep or alter the PCM block.
// Coarsen existing bins in place so the entire overview fits in 512 KiB.
class TakePeaks {
  constructor(){
    this.frames=0;this.step=128;
    this.bins=new Float32Array(32768*4);
  }
  push(pcm){
    const b=this.bins;
    let i=0;
    while(i<pcm.length){
      if(this.frames===this.step*b.length/4){
        for(let k=0;k<b.length/2;k+=4){
          const p=2*k;
          b[k]=Math.min(b[p],b[p+4]);b[k+1]=Math.max(b[p+1],b[p+5]);
          b[k+2]=Math.min(b[p+2],b[p+6]);b[k+3]=Math.max(b[p+3],b[p+7]);
        }
        this.step*=2;
      }
      const k=4*Math.floor(this.frames/this.step),offset=this.frames%this.step;
      if(!offset)b.fill(0,k,k+4);
      const end=Math.min(pcm.length,i+2*(this.step-offset));
      this.frames+=(end-i)/2;
      for(;i<end;i+=2){
        const l=pcm[i],r=pcm[i+1];
        b[k]=Math.min(b[k],l);b[k+1]=Math.max(b[k+1],l);
        b[k+2]=Math.min(b[k+2],r);b[k+3]=Math.max(b[k+3],r);
      }
    }
  }
  columns(from,to,width){
    const b=this.bins,n=Math.max(1,Math.ceil(width)),out=new Float32Array(n*4);
    const delta=(to-from)/n;
    for(let x=0;x<n;x++){
      const end=4*Math.ceil(Math.min(this.frames,from+(x+1)*delta)/this.step);
      const j=4*x;
      for(let i=4*Math.floor(Math.max(0,from+x*delta)/this.step);i<end;i+=4){
        out[j]=Math.min(out[j],b[i]);out[j+1]=Math.max(out[j+1],b[i+1]);
        out[j+2]=Math.min(out[j+2],b[i+2]);out[j+3]=Math.max(out[j+3],b[i+3]);
      }
    }
    return out;
  }
}

function singleTakeView(){
  const at=selected()?start:cursor;
  const plot=document.createElement('canvas'),mini=document.createElement('canvas');
  plot.id='takePlot';mini.id='takeOverview';
  plot.setAttribute('aria-label','Live recording waveform');
  wave.insertBefore(plot,$('#recbar'));overview.append(mini);
  document.body.classList.add('capturing');
  const controls=$$('#ranges,#history,#zoom,#overview');
  for(const el of controls)el.inert=true;
  function paint(p){
    const [g,w,h]=canvas(plot),top=ruler?31:0;
    if(!w||h<=top)return;
    const classic=classicView(),span=30*RATE;
    // Follow the last 30 seconds without squeezing the waveform as it grows.
    const from=Math.max(0,p.frames-27*RATE),x=w*(p.frames-from)/span;
    const t=at+from;
    if(ruler){g.fillStyle=classic?'#383d44':'#171c23';g.fillRect(0,0,w,top);}
    const tick=w>1150?2:w>520?5:10;
    for(let i=Math.ceil(t/RATE*5/tick);i*RATE*tick/5<=t+span;i++){
      const frame=i*RATE*tick/5,px=Math.round((frame-t)*w/span);
      if(i%5===0){
        g.fillStyle='#ffffff0e';g.fillRect(px,top,1,h-top);
        if(ruler){g.fillStyle='#bccbdc';g.fillText(time(frame).split('.')[0],px+5,16);}
      }
      if(ruler){g.fillStyle='#8292a4';g.fillRect(px,top-(i%5?5:10),1,i%5?5:10);}
    }
    g.fillStyle=classic?'#80b7fb0e':'#57dbbd0e';g.fillRect(0,top,x,h-top);
    const row=(h-top)/2;
    for(let i=0;i<2;i++){
      const y=top+row*i;
      g.fillStyle='#ffffff23';g.fillRect(0,y,w,1);g.fillRect(0,y+row/2,w,1);
      g.fillStyle=classic?'#8fc2ff':'#75e3ce';g.fillText(i?'R':'L',9,y+16);
    }
    if(x>0)plotPeaks(g,x,h,p.columns(from,p.frames,x*devicePixelRatio),top);
    g.fillStyle='#ff637e';g.fillRect(Math.max(0,x-1),top,2,h-top);
    g.beginPath();g.moveTo(x-6,top);g.lineTo(x+6,top);g.lineTo(x,top+9);g.fill();
    const [m,mw,mh]=canvas(mini);
    const total=Math.max(span,p.frames),mx=p.frames*mw/total;
    if(mx>0)plotPeaks(m,mx,mh,p.columns(0,p.frames,mx),0,true);
    m.strokeStyle='#97c4ec88';m.strokeRect(mw*from/total+.5,.5,mw*(Math.min(p.frames,from+span)-from)/total-1,mh-1);
    const [sec,ms]=time(at+p.frames).split('.');
    $('#pos').textContent=sec;$('#ms').textContent=(classic?':':'.')+ms;
    $('#total').textContent=(classic?'':'/ ')+time(lengthFrames-(end-start)+p.frames);
  }
  return {paint,close(){
    plot.remove();mini.remove();document.body.classList.remove('capturing');
    for(const el of controls)el.inert=false;
  }};
}

function openTakeView(){
  const peaks=new TakePeaks();
  const view=window.Multi?.active?Multi.takeView():singleTakeView();
  let last=-1;
  const observer=new ResizeObserver(()=>{last=-1;});
  observer.observe(window.Multi?.active?$('#mtScroll'):wave);
  return {
    push:data=>peaks.push(new Float32Array(data)),
    tick(){if(last!==peaks.frames){last=peaks.frames;view.paint(peaks);}},
    close(){observer.disconnect();view.close();}
  };
}
