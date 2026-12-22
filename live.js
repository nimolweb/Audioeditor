'use strict';
// Both dialogs use the same host effect as Apply. Keep the current audio
// playing until the replacement is ready, then crossfade at the same position.
window.LiveEffects=(()=>{
  let active=null;
  const read=async parts=>floats(await rpc('pcm',{parts}));
  function single(parts){
    return {length:size(parts),read:(a,b)=>read(segment(parts,a,b))};
  }
  function lane(region){
    const t={clips:region.clips,mute:false,solo:false,volume:100,pan:0};
    return {length:region.length,read:async(a,b)=>(await WaveMix.render([t],a,b,read,segment)).pcm};
  }
  function buffer(pcm){
    if(!pcm.length||pcm.length%2)throw Error('No preview audio.');
    const audio=ctx.createBuffer(2,pcm.length/2,RATE);
    for(let ch=0;ch<2;ch++){
      const data=audio.getChannelData(ch);
      for(let i=0;i<data.length;i++)data[i]=pcm[2*i+ch];
    }
    return audio;
  }
  function attach(modal,original,render,commit){
    const playButton=modal.querySelector('#preview'),apply=modal.querySelector('#apply');
    const controls=document.createElement('div');controls.className='liveControls';
    controls.innerHTML='<button type="button" id="bypass" aria-pressed="false" disabled>Bypass</button>'+
      '<span id="liveState" role="status">Loop preview</span><output id="liveTime"></output>';
    playButton.closest('.buttons').before(controls);
    const bypass=controls.querySelector('#bypass'),status=controls.querySelector('#liveState'),clock=controls.querySelector('#liveTime');
    let enabled=false,dry=false,requested=0,completed=0,stream=null,frame=0,previous=0;
    let pending=null,queued=null,lastArgs,closed=false,applying=false,opening=0;
    const pins=new Set();
    const api={retain(keep){for(const id of pins)keep.add(id);},stop};
    function show(){
      playButton.innerHTML=svg(enabled?'Square':'Play')+(enabled?'Stop':'Preview');
      bypass.disabled=!enabled;bypass.setAttribute('aria-pressed',String(dry));
      controls.dataset.revision=String(completed);
      controls.dataset.playing=String(!!stream);
    }
    function fail(e){
      if(!closed&&!applying&&e.message!=='Cancelled'){stop();showError(e);}
    }
    function discard(s,at=0){
      if(!s)return;
      clearTimeout(s.timer);
      const now=ctx.currentTime;
      s.bus.gain.cancelScheduledValues(now);s.bus.gain.setValueAtTime(s.bus.gain.value,now);
      if(at)s.bus.gain.linearRampToValueAtTime(0,at);
      else s.bus.gain.value=0;
      for(const n of s.nodes){try{n.stop(at||now);}catch{}}
      setTimeout(()=>s.bus.disconnect(),at?Math.max(100,(at-now)*1000+30):0);
    }
    function position(s,when=ctx.currentTime){
      return s?(s.start+Math.max(0,Math.round((when-s.origin)*RATE)))%s.view.length:0;
    }
    function animate(){
      if(!enabled)return;
      if(stream){
        clock.textContent=time(position(stream));
        if(window.Multi?.active)Multi.previewMeter();else monitor();
      }
      frame=requestAnimationFrame(animate);
    }
    function schedule(s,audio,offset,loop){
      const node=ctx.createBufferSource();node.buffer=audio;node.loop=loop;node.connect(s.bus);
      s.nodes.add(node);node.onended=()=>{s.nodes.delete(node);node.disconnect();};
      node.start(s.when,offset/RATE);
      s.when+=(audio.length-offset)/RATE;
    }
    async function feed(s){
      if(s!==stream||!enabled)return;
      try{
        if(s.when<ctx.currentTime+1.6){
          const left=s.next,right=Math.min(s.view.length,left+RATE*2);
          const pcm=await s.view.read(left,right);
          if(s!==stream||!enabled)return;
          const audio=buffer(pcm);
          if(s.when<ctx.currentTime){
            const late=Math.ceil((ctx.currentTime-s.when)*RATE);
            s.origin+=late/RATE;s.when+=late/RATE;
          }
          schedule(s,audio,0,false);
          s.next=right%s.view.length;
        }
        s.timer=setTimeout(()=>feed(s),s.when>ctx.currentTime+1.6?60:0);
      }catch(e){if(s===stream)fail(e);}
    }
    async function swap(view,ids,epoch){
      if(!view.length)throw Error('Nothing to preview in this range.');
      const small=view.length<=RATE*3;
      const start=position(stream)%view.length;
      // Only read bounded blocks. Include a margin for the next crossfade,
      // wrapping through the beginning if the playhead is near the loop edge.
      const begin=small?0:start,finish=Math.min(view.length,begin+(small?RATE*3:RATE*2));
      let pcm=await view.read(begin,finish);
      if(epoch!==requested||!enabled)return false;
      if(!small&&finish===view.length&&finish-begin<RATE*2){
        const head=await view.read(0,RATE*2-(finish-begin));
        const joined=new Float32Array(pcm.length+head.length);joined.set(pcm);joined.set(head,pcm.length);pcm=joined;
      }
      if(epoch!==requested||!enabled)return false;
      const audio=buffer(pcm);
      const at=ctx.currentTime+.018;
      const cursor=position(stream,at)%view.length;
      let offset=(cursor-begin+view.length)%view.length;
      if(offset>=audio.length)offset=0;
      const s={view,ids,bus:ctx.createGain(),nodes:new Set(),origin:at,when:at,start:(begin+offset)%view.length,
        next:(begin+audio.length)%view.length};
      s.bus.connect(out);s.bus.gain.setValueAtTime(0,at);s.bus.gain.linearRampToValueAtTime(1,at+.018);
      schedule(s,audio,offset,small);
      const old=stream;stream=s;discard(old,at+.018);
      if(!small)feed(s);
      if(old)for(const id of old.ids)pins.delete(id);
      completed++;show();status.textContent=dry?'Original · looping':'Effect · looping';
      return true;
    }
    // Coalesce input without waiting for pointerup. Rendering stays serialized
    // across the single worker and the native engine. Ignore stale completions.
    function pump(){
      if(pending||!enabled||!queued)return;
      const job=queued;queued=null;
      pending=(async()=>{
        const ids=new Set(),reserve=part=>{ids.add(part.id);pins.add(part.id);return part;};
        let used=false;
        try{
          const view=job.dry?original:await render(job.args,reserve,()=>!enabled||job.epoch!==requested);
          if(!enabled||job.epoch!==requested)return;
          used=await swap(view,ids,job.epoch);
        }catch(e){if(enabled&&job.epoch===requested)fail(e);}
        finally{
          if(!used)for(const id of ids)pins.delete(id);
          collect();
        }
      })().finally(()=>{pending=null;if(enabled&&queued)pump();});
    }
    function update(force=false){
      if(!enabled||closed||applying||!ctx||ctx.state!=='running')return;
      const args=[...modal.querySelectorAll('.arg')];
      if(args.some(e=>!e.value||!e.checkValidity()))return;
      const values=args.map(e=>+e.value);
      const signature=JSON.stringify([dry,modal.querySelector('#mtEffect')?.value,values]);
      if(!force&&lastArgs===signature)return;
      lastArgs=signature;
      queued={args:values,dry,epoch:++requested};
      status.textContent=stream?'Updating…':'Preparing…';pump();
    }
    function stop(){
      const wasActive=enabled;
      enabled=false;dry=false;requested++;opening++;queued=null;
      if(active===api)active=null;
      cancelAnimationFrame(frame);discard(stream);stream=null;
      if(wasActive&&pending)native.postMessage({op:'cancel'});
      pins.clear();clock.textContent='';status.textContent='Loop preview';show();
      if(wasActive){
        collect();meterReset();
        if(window.Multi?.active)Multi.refreshMeter();else drawAnalysis().catch(()=>{});
      }
    }
    playButton.onclick=async()=>{
      if(enabled){stop();return;}
      if(busy||applying||closed)return;
      if([...modal.querySelectorAll('.arg')].some(x=>!x.reportValidity()))return;
      active?.stop();active=api;enabled=true;show();
      const id=++opening;
      status.textContent='Starting audio…';
      const delay=setTimeout(()=>{
        if(id===opening&&enabled)status.textContent='Check audio output or stop and retry';
      },4000);
      try{
        await initAudio();if(id!==opening||!enabled||closed)return;
        animate();update(true);
      }catch(e){if(id===opening)fail(e);}
      finally{clearTimeout(delay);}
    };
    bypass.onclick=()=>{dry=!dry;show();update(true);};
    const input=()=>queueMicrotask(()=>{if(!dry)update();});
    modal.addEventListener('input',input);modal.addEventListener('change',input);
    apply.onclick=async()=>{
      if(busy||applying||closed)return;
      const args=[...modal.querySelectorAll('.arg')];
      if(args.some(e=>!e.value||!e.reportValidity()))return;
      applying=true;apply.disabled=true;
      try{
        stop();await pending;
        if(!closed&&modal.open)await commit(args.map(e=>+e.value));
      }catch(e){if(!closed)showError(e);}
      finally{applying=false;apply.disabled=false;}
    };
    modal.onclose=()=>{
      closed=true;modal.removeEventListener('input',input);modal.removeEventListener('change',input);stop();
    };
    show();
  }
  return {attach,single,lane,retain(keep){active?.retain(keep);},get active(){return !!active;}};
})();
