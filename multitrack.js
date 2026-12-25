'use strict';
window.Multi=(()=>{
  const el=document.createElement('section');el.id='mt';el.hidden=true;document.body.append(el);
  const button=(id,icon,text,hint=text,cls='')=>'<button type="button" class="'+cls+'" data-m="'+id+'" title="'+hint+'" aria-label="'+hint+'">'+(icon?svg(icon):'')+text+'</button>';
  const icon=(id,name,hint)=>button(id,name,'',hint,'mtIcon');
  const colors=['#78baff','#45d7bc','#daa2ff','#f5b367','#fa8eaa','#a7d87d'];
  const inputs='.wavecut,.wav,.mp3,.flac,.m4a,.ogg,.opus,.aac,.aiff,.aif,.wma,.webm,.mp4,.mov,.mkv';
  el.innerHTML='<div class="mtHead"><div class="mtBrand"><img alt="">Wavecut</div>'+
    '<div class="mtMode">'+button('leave','','Single track')+'<strong>Multitrack</strong></div>'+
    '<span id="mtTitle"></span><div class="grow"></div>'+icon('theme','SlidersHorizontal','Switch theme')+
    button('vocal','','','Vocal Studio','vsLaunch')+button('open','FolderOpen','Add audio','Add tracks or open a project')+button('save','','Save project')+
    button('export','Download','Export mix','Export the audible mix','primary')+'</div>'+
    '<div class="mtBar">'+icon('home','SkipBack','Go to start')+icon('play','Play','Play or pause (Space)')+icon('stop','Square','Stop')+
    button('record','','<span class="rec"></span>','Record a new track (R)','mtIcon')+
    '<output id="mtClock"></output><span id="mtDur"></span><i></i>'+icon('undo','Undo2','Undo')+icon('redo','Redo2','Redo')+
    button('split','SplitSquareHorizontal','Split','Split clip at playhead (S)')+icon('cut','Scissors','Cut selection')+icon('copy','Copy','Copy selection or clip')+icon('paste','Clipboard','Paste at playhead')+
    icon('delete','Trash2','Delete selection or clip')+icon('trim','Crop','Keep only selection on this track')+
    icon('silence','VolumeX','Silence selection')+icon('analysis','AudioLines','Show or hide frequency and spectrum')+'<div class="grow"></div>'+icon('out','ZoomOut','Zoom out')+
    icon('in','ZoomIn','Zoom in')+icon('fit','Maximize2','Fit project')+'</div>'+
    '<div id="mtScroll"><div id="mtSheet"><div class="mtTop"><div class="mtCorner">'+button('add','Plus','Add track')+
    icon('from','FileAudio2','Copy current single-track audio here')+icon('clear','X','Close project')+'</div><div id="mtRule"></div></div>'+
    '<div id="mtRows"></div><div id="mtNeedle"></div></div><div id="mtEmpty"><div>'+svg('AudioLines')+
    '<h2>Start a multitrack project</h2><p>Drop audio files here to give each one its own track.</p><div class="row">'+
    button('open','FolderOpen','Add audio','Choose audio files','primary')+button('demo','Headphones','Try a sample')+'</div></div></div></div>'+
    '<div class="mtFoot"><strong id="mtCount"></strong><span id="mtTip">Drag a clip title to move it. Drag the line under a track to resize it.</span>'+
    '<div class="grow"></div><span id="mtLevel"></span><span>48 kHz · Stereo</span></div>';
  const sc=$('#mtScroll'),sheet=$('#mtSheet'),rows=$('#mtRows'),rule=$('#mtRule'),bar=$('#mtNeedle');
  const get=id=>el.querySelector('[data-m="'+id+'"]');
  const clean=(s,base='Audio')=>Array.from(String(s||'').replace(/[\x00-\x1f]/g,' ').trim()).slice(0,78).join('')||base;
  const lane=(name,clips=[])=>({name:clean(name),height:176,volume:100,pan:0,solo:false,mute:false,clips});
  const clip=(name,parts,at=0)=>({name:clean(name),parts,at});
  const isProject=doc=>doc?.tags?.['wavecut.multitrack']!==undefined;
  let tracks=[],history=[tracks],index=0,baseline=tracks,ti=0,ci=-1,pos=0,scale=1,pps=50,width=0;
  let title='Untitled',copy=null,playing=null,aborted=false,gesture=null,first=true,paint=0;
  const duration=()=>WaveMix.extent(tracks),current=()=>tracks[ti]?.clips[ci];
  let selection=null;
  const activeRange=()=>selection&&selection.track===tracks[ti]&&selection.b>selection.a?selection:null;
  const dirty=()=>tracks!==baseline;
  const analysis=createAnalysis({root:el,button:get('analysis'),getTracks:()=>tracks,target:()=>ti,at:()=>pos,
    playing:()=>playing,render:(list,a,b,stop)=>WaveMix.render(list,a,b,read,segment,stop)});
  const overlay=document.createElement('div');overlay.className='mtSelection';
  overlay.innerHTML='<b data-edge="a"></b><b data-edge="b"></b>';
  function setRange(a,b){
    selection=b>a?{a,b,track:tracks[ti]}:null;
  }
  function markRange(){
    const range=activeRange(),lane=rows.children[ti]?.querySelector('.mtLane');
    if(!range||!lane){overlay.remove();return;}
    if(overlay.parentNode!==lane)lane.append(overlay);
    overlay.style.left=range.a*pps/RATE+'px';overlay.style.width=(range.b-range.a)*pps/RATE+'px';
  }
  function retain(keep){
    for(const entries of history)for(const t of entries)for(const c of t.clips)for(const p of c.parts)keep.add(p.id);
    if(copy)for(const c of copy.clips)for(const p of c.parts)keep.add(p.id);
  }
  function sync(){
    native.postMessage({op:'state',name:el.hidden?docName||null:title+' · Multitrack',
      data:dirty()||saved!==timeline[pointer]?'dirty':'clean'});
    $('#mtTitle').textContent=title+(dirty()?' *':'');
  }
  function changed(){
    ti=clamp(ti,0,Math.max(0,tracks.length-1));if(!current())ci=-1;
    if(!activeRange())selection=null;PointerTime.hide();
    pos=clamp(pos,0,WaveMix.MAX);collect();sync();if(!el.hidden)draw();
  }
  function edit(mutator,preserve=false){
    pause();const old=activeRange(),next=structuredClone(tracks);mutator(next);
    WaveMix.validate(next);history.splice(++index);history.push(next);tracks=next;
    selection=preserve&&old?{...old,track:tracks[ti]}:null;
    if(history.length>61){history.shift();index--;}
    changed();
  }
  function reset(next,name,position=0){
    pause();history=[next];tracks=baseline=next;index=ti=0;ci=-1;pos=position;copy=null;title=name;
    scale=1;sc.scrollLeft=sc.scrollTop=0;first=false;changed();
  }
  function add(docs){
    if(!docs.length)return;
    edit(next=>{
      ti=next.length;ci=0;
      for(const doc of docs)next.push(lane(doc.name,[clip(doc.name,doc.parts||[doc.part],doc.at||0)]));
    });
    sc.scrollTop=sc.scrollHeight;
  }
  function fromSingle(){
    if(lengthFrames)add([{name:docName||'Single track',parts:parts.slice()}]);
  }
  function enter(seed=true){
    if(busy||recording)return;
    stop(false);PointerTime.hide();hideMenu();el.hidden=false;document.body.classList.add('inMix');
    if(first&&seed&&lengthFrames)fromSingle();
    first=false;sync();draw();
  }
  function leave(){
    pause();PointerTime.hide();el.hidden=true;document.body.classList.remove('inMix');sync();refresh();
  }
  function confirmReplace(){
    if(!dirty())return true;
    const d=dialog('Replace multitrack project?','<p>Unsaved multitrack changes will be lost. Your single-track session stays open.</p>'+buttons('Discard changes'));
    return new Promise(resolve=>{d.onclose=()=>resolve(false);$('#apply').onclick=()=>{resolve(true);d.close();};});
  }
  async function openProject(doc){
    try{
      const data=WaveMix.unpack(doc);
      if(!await confirmReplace())return;
      enter(false);reset(data.tracks,clean(doc.name,'Project'),data.position);focusTime();
    }finally{collect();}
  }
  async function importFiles(files,grant){
    if(busy||recording||$('#modal').open)return;
    if(files&&files.length>64)throw Error('Add up to 64 files at once.');
    if(!files&&!grant&&platform.kind!=='tauri'){
      const input=document.createElement('input');input.type='file';input.multiple=true;input.accept=inputs;
      input.onchange=()=>importFiles([...input.files]).catch(showError);input.click();return;
    }
    pause();stop(false);aborted=false;
    try{
      const docs=await work('Opening tracks…',async()=>{
        if(!files)return grant?rpc('dropTracks',{grant}):rpc('openTracks');
        const docs=[];
        for(const f of files){if(aborted)throw Error('Cancelled');docs.push(await rpc('drop',{},f));}
        return docs;
      });
      if(!docs?.length||aborted)return;
      if(docs.some(isProject)){
        if(docs.length!==1)throw Error('Open one multitrack project at a time, then add audio.');
        return await openProject(docs[0]);
      }
      if(el.hidden)enter(false);
      add(docs);
    }finally{collect();}
  }
  const read=async parts=>floats(await rpc('pcm',{parts}));
  const block=(a,b,cancel)=>WaveMix.render(tracks,a,b,read,segment,cancel);
  function peak(level){
    $('#mtLevel').textContent=level>1?'Clipping · lower volume':level>0?(20*Math.log10(level)).toFixed(1)+' dB':'';
    $('#mtLevel').classList.toggle('hot',level>1);
  }
  async function saveMix(){
    pause();
    const data=WaveMix.pack(tracks,pos);data.name=title==='Untitled'?data.name:title;
    const name=await work('Saving multitrack project…',()=>rpc('save',data));
    if(name){title=clean(name);baseline=tracks;sync();notice((platform.kind==='tauri'?'Saved ':'Download requested for ')+name);}
  }
  function exportDialog(){
    pause();
    const range=activeRange(),n=duration();
    WaveExport.open({mix:true,frames:n,position:pos,
      selection:range&&range.a<n?[range.a,Math.min(range.b,n)]:null,send:exportMix});
  }
  async function exportMix(options,from=0,to=duration()){
    if(typeof options==='string')options={format:options,channels:2,rate:RATE,bitrate:192};
    if(to<=from||busy)return;
    aborted=false;
    return work('Mixing tracks…',async()=>{
      let writing=false,high=0;
      try{
        await rpc('recStart');writing=true;
        for(let a=from;a<to;a+=3*RATE){
          const next=Math.min(a+3*RATE,to);
          const {pcm,peak}=await block(a,next,()=>aborted);
          high=Math.max(high,peak);
          if(aborted)throw Error('Cancelled');
          await rpc('recBlock',{batch:true,data:platform.kind==='worker'?pcm.buffer:base64(pcm.buffer)});
          $('#busy b').textContent='Mixing tracks · '+Math.round((next-from)*100/(to-from))+'%';
        }
        if(aborted)throw Error('Cancelled');
        const mixed=await rpc('recFinish');writing=false;peak(high);
        if(aborted)throw Error('Cancelled');
        $('#busy b').textContent=options.preview?'Encoding preview…':'Exporting mix…';
        const result=await rpc('export',{parts:[mixed],name:'Mix.wav',tags:{},...options});
        if(options.preview)preview=result;
        return result;
      }finally{if(writing)await rpc('recCancel');collect();}
    });
  }
  function pause(){
    if(!playing)return;
    const r=playing;playing=null;clearTimeout(r.timer);
    for(const node of r.nodes){try{node.stop();}catch{}node.disconnect();}
    peak(0);clock();analysis.refresh();
  }
  async function playMix(){
    if(playing){pause();return;}
    const range=activeRange(),n=range?.b??duration();if(!n)return;
    if(pos>=n||pos<(range?.a||0))pos=range?.a||0;
    const r=playing={nodes:new Set(),next:pos,when:0};clock();
    async function queue(){
      if(playing!==r)return;
      try{
        if(r.when>ctx.currentTime+1.0){r.timer=setTimeout(queue,70);return;}
        const a=r.next,b=Math.min(n,a+RATE/2);
        const track=analysis.tap();
        const tap=track?{track,samples:new Float32Array((b-a)*2)}:null;
        const {pcm,peak:level}=await WaveMix.render(tracks,a,b,read,segment,()=>playing!==r,tap);
        if(playing!==r)return;
        const audio=ctx.createBuffer(2,b-a,RATE);
        for(let ch=0;ch<2;ch++){
          const buf=audio.getChannelData(ch);
          for(let i=0;i<buf.length;i++)buf[i]=pcm[2*i+ch];
        }
        const s=ctx.createBufferSource();s.buffer=audio;s.connect(out);
        s.begin=Math.max(ctx.currentTime+.012,r.when);s.frame=a;s.level=level;s.tap=tap;
        s.onended=()=>{s.disconnect();r.nodes.delete(s);if(playing===r&&b===n){pos=n;pause();}};
        s.start(s.begin);r.nodes.add(s);r.when=s.begin+(b-a)/RATE;r.next=b;
        if(b<n)r.timer=setTimeout(queue,0);
      }catch(e){if(playing===r){pause();showError(e);}}
    }
    function frame(){
      if(playing!==r)return;
      let selectedPcm;
      for(const s of r.nodes)if(s.begin<=ctx.currentTime){
        pos=Math.min(n,s.frame+Math.min(s.buffer.length,Math.round((ctx.currentTime-s.begin)*RATE)));peak(s.level);
        if(s.tap?.track===analysis.tap()&&s.tap)selectedPcm=s.tap.samples.subarray(2*clamp(pos-s.frame,0,Math.max(0,s.buffer.length-fftSize)));
      }
      analysis.live(selectedPcm);clock();focusTime();requestAnimationFrame(frame);
    }
    try{await initAudio();queue();frame();}catch(e){pause();throw e;}
  }
  function focusTime(){
    const x=pos/RATE*pps;
    if(x<sc.scrollLeft||x>sc.scrollLeft+sc.clientWidth-rule.offsetLeft-10)sc.scrollLeft=Math.max(0,x-50);
  }
  let take=null;
  function takeView(){
    const at=pos,scroll=[sc.scrollLeft,sc.scrollTop];
    const row=document.createElement('div');
    row.className='mtRow mtTake';
    row.innerHTML='<div class="mtStrip"><div class="mtName"><span class="rec"></span>Recording</div>'+
      '<output></output><div class="mtBtns">'+button('stop','Square','Stop')+button('discard','X','Discard')+
      '</div></div><div class="mtLane"><canvas aria-label="Live track waveform"></canvas></div>';
    const plot=row.querySelector('canvas'),elapsed=row.querySelector('output');
    take={at};rows.inert=true;sheet.insertBefore(row,bar);draw();
    sc.scrollTop=sc.scrollHeight;
    function paint(p){
      const tip=at+p.frames;
      if(tip/RATE*pps>=width-6)draw();
      const view=Math.max(1,sc.clientWidth-rule.offsetLeft),head=tip/RATE*pps;
      if(head<sc.scrollLeft||head>sc.scrollLeft+view*.92)
        sc.scrollLeft=Math.max(0,head-view*.80);
      plot.style.left=sc.scrollLeft+'px';plot.style.width=view+'px';
      const [g,w,h]=canvas(plot);
      const x0=at/RATE*pps-sc.scrollLeft,left=Math.max(0,x0),right=Math.min(w,head-sc.scrollLeft);
      const span=right-left;
      if(span>0){
        g.fillStyle='#ff70841c';g.fillRect(left,5,span,h-10);
        g.fillStyle='#ff8394';g.fillRect(left,5,span,2);
        g.save();g.translate(left,0);
        const data=p.columns(Math.max(0,Math.round((left-x0)*RATE/pps)),p.frames,span*devicePixelRatio);
        plotPeaks(g,span,h,data,0,true);g.restore();
      }
      elapsed.textContent=time(p.frames);clock();
      $('#mtDur').textContent='/ '+time(Math.max(tip,duration()));
    }
    return {paint,close(){
      take=null;row.remove();rows.inert=false;draw();
      sc.scrollLeft=scroll[0];sc.scrollTop=scroll[1];
    }};
  }
  function clock(){
    $('#mtClock').textContent=time(recording?recording.frames:pos);
    const head=take&&recording?take.at+recording.frames:pos;
    bar.style.left=(rule.offsetLeft+head/RATE*pps)+'px';
    if(get('play').dataset.on!==String(!!playing)){
      get('play').dataset.on=String(!!playing);get('play').innerHTML=svg(playing?'Pause':'Play');
    }
    get('record').classList.toggle('active',!!recording);
  }
  function actions(){
    const c=current(),n=duration(),range=activeRange();
    for(const id of ['save','export','play'])get(id).disabled=!n;
    get('undo').disabled=index===0;get('redo').disabled=index===history.length-1;
    get('paste').disabled=!copy||!tracks.length;get('from').disabled=!lengthFrames;
    get('split').disabled=!!range||!c||pos<=c.at||pos>=c.at+size(c.parts);
    get('delete').disabled=get('copy').disabled=get('cut').disabled=!c&&!range;
    get('trim').disabled=get('silence').disabled=!range;markRange();
    $('.mtFoot').classList.toggle('selecting',!!range);
    get('in').disabled=scale>=256;get('out').disabled=scale<=1;
    $('#mtDur').textContent='/ '+time(n);
    $('#mtCount').textContent=tracks.length+(tracks.length===1?' track':' tracks');
    $('#mtTip').textContent=range?'Start '+time(range.a)+'    End '+time(range.b)+'    Length '+time(range.b-range.a):
      'Drag the waveform to select. Drag the title to move. Drag the bottom edge to resize.';
    clock();
  }

  function draw(){
    if(el.hidden)return;
    const w=sc.clientWidth-$('.mtCorner').offsetWidth;
    width=Math.max(100,w)*scale;
    pps=width/Math.max(1,duration()?duration()*1.06/RATE:30);
    if(take){
      pps=clamp(pps,24,Math.max(48,w/12));
      width=Math.max(w,Math.ceil(pps*Math.max(duration()/RATE*1.06,(take.at+recording.frames)/RATE+15)));
    }
    sheet.style.width=(width+$('.mtCorner').offsetWidth)+'px';
    $('.mtBrand img').src=classicView()?'logo-blue.svg':'logo.svg';
    const want=84/pps,pow=10**Math.floor(Math.log10(want));
    const tick=[1,2,5,10].map(n=>n*pow).find(v=>v>=want);
    sheet.style.setProperty('--step',tick*pps+'px');rule.replaceChildren();
    for(let i=0;i*tick*pps<width;i++){
      const mark=document.createElement('span');mark.style.left=i*tick*pps+'px';
      const s=i*tick;mark.textContent=s>=60?time(Math.round(s*RATE)).slice(0,tick>=1?-4:undefined):+(s.toFixed(5))+'s';rule.append(mark);
    }
    $('#mtEmpty').hidden=!!take||!!tracks.length;rows.replaceChildren();
    tracks.forEach((t,i)=>{
      const row=document.createElement('div');row.className='mtRow';row.dataset.row=i;
      row.style.setProperty('--tone',colors[i%colors.length]);row.style.height=t.height+'px';
      row.classList.toggle('short',t.height<136);row.classList.toggle('tiny',t.height<100);
      row.classList.toggle('muted',!WaveMix.gains(t,tracks.some(k=>k.solo)).some(Boolean));
      row.innerHTML='<div class="mtStrip"><div class="mtName"><b>'+String(i+1).padStart(2,'0')+'</b>'+
        '<input maxlength="78" data-field="name" aria-label="Track name">'+icon('fold',t.height<136?'Plus':'Maximize2','Collapse or expand track')+
        icon('remove','X','Remove track')+'</div><div class="mtBtns">'+button('mute','','Mute')+button('solo','','Solo')+
        button('fx','SlidersHorizontal','Effects','Apply an effect to this track')+'</div>'+
        ['volume','pan'].map(k=>'<label><span>'+(k==='volume'?'Vol':'Pan')+'</span><input aria-label="Track '+k+'" type="range" min="'+
          (k==='volume'?0:-100)+'" max="'+(k==='volume'?200:100)+'" data-field="'+k+'"><output></output></label>').join('')+
        '</div><div class="mtLane"></div><div class="mtResize" tabindex="0" role="separator" aria-orientation="horizontal" aria-label="Resize track '+(i+1)+'" aria-valuemin="68" aria-valuemax="640" aria-valuenow="'+t.height+'"></div>';
      for(const k of ['mute','solo'])row.querySelector('[data-m="'+k+'"]').setAttribute('aria-pressed',t[k]);
      row.querySelector('[data-m="fx"]').disabled=!t.clips.length;
      for(const input of row.querySelectorAll('input')){input.value=t[input.dataset.field];if(input.type==='range')readout(input);}
      const lane=row.querySelector('.mtLane');
      t.clips.forEach((c,j)=>{
        const cell=document.createElement('div');cell.className='mtClip';cell.dataset.clip=j;
        cell.tabIndex=0;cell.setAttribute('role','button');cell.setAttribute('aria-label',c.name+' at '+time(c.at));
        cell.setAttribute('aria-description','Drag title to move, drag waveform to select');
        cell.style.left=(c.at/RATE*pps)+'px';cell.style.width=Math.max(3,size(c.parts)/RATE*pps)+'px';
        cell.innerHTML='<strong></strong><canvas></canvas>';cell.firstChild.textContent=c.name;lane.append(cell);
      });
      rows.append(row);
    });
    select(ti,ci);renderVisible();analysis.refresh();
  }
  function readout(input){
    paintRange(input);const n=+input.value;
    input.nextElementSibling.textContent=input.dataset.field==='pan'?(n===0?'C':Math.abs(n)+(n<0?'L':'R')):n+'%';
  }
  function select(i,j){
    if(i!==ti)selection=null;ti=i;ci=j;
    rows.querySelectorAll('.chosen').forEach(e=>e.classList.remove('chosen'));
    const r=rows.children[i];r?.classList.add('chosen');r?.querySelectorAll('.mtClip')[j]?.classList.add('chosen');actions();
  }
  function renderVisible(){
    cancelAnimationFrame(paint);
    paint=requestAnimationFrame(async()=>{
      const generation=paint,view=sc.getBoundingClientRect();
      const edge=view.left+$('.mtCorner').offsetWidth;
      for(const canvas of rows.querySelectorAll('canvas')){
        if(paint!==generation||el.hidden)return;
        const box=canvas.parentElement.getBoundingClientRect();
        if(box.right<=edge||box.left>=view.right||box.bottom<view.top||box.top>view.bottom){
          if(canvas.dataset.key){canvas.width=0;delete canvas.dataset.key;}continue;
        }
        const c=tracks[+canvas.closest('.mtRow').dataset.row].clips[+canvas.parentElement.dataset.clip];
        const len=size(c.parts),left=Math.max(0,edge-box.left-30),right=Math.min(box.width,view.right-box.left+30);
        const lo=Math.max(0,Math.floor(left*len/box.width)),hi=Math.min(len,Math.ceil(right*len/box.width));
        const w=Math.min(5000,Math.max(1,Math.round((right-left)*Math.min(devicePixelRatio,2))));
        const key=[lo,hi,w].join('-');if(canvas.dataset.key===key||hi<=lo)continue;
        try{
          const samples=floats(await rpc('peaks',{parts:segment(c.parts,lo,hi),width:w}));
          if(!canvas.isConnected||generation!==paint)return;
          canvas.width=w;canvas.height=180;canvas.dataset.key=key;
          canvas.style.left=left+'px';canvas.style.width=(right-left)+'px';
          const g=canvas.getContext('2d');g.fillStyle=getComputedStyle(canvas).getPropertyValue('--tone');
          for(let x=0;x<w;x++){
            const high=Math.max(samples[x*4+1],samples[x*4+3]),low=Math.min(samples[x*4],samples[x*4+2]);
            g.fillRect(x,90-high*86,1,Math.max(1.6,(high-low)*86));
          }
        }catch(e){if(canvas.isConnected&&generation===paint)notice(e.message);}
      }
    });
  }
  function setHeight(i,n){
    const value=clamp(Math.round(n),68,640);if(value===tracks[i].height){draw();return;}
    edit(next=>next[i].height=value,true);
  }
  const frameAt=x=>clamp(Math.round((x-rule.getBoundingClientRect().left)*RATE/pps),0,WaveMix.MAX);
  function hover(e){
    const box=sc.getBoundingClientRect();
    const area={top:box.top,bottom:box.bottom,left:box.left+$('.mtCorner').offsetWidth,right:box.right};
    if(e.clientY<box.top||e.clientY>box.bottom||gesture?.resize||e.target.closest('.mtResize'))return PointerTime.hide();
    const row=e.target.closest('.mtRow');
    const range=(gesture?.selecting||!row||+row.dataset.row===ti)?activeRange():null;
    PointerTime.show(e,area,frameAt(e.clientX),range?.a,range?.b);
  }
  function point(e){
    if(e.button!==0||busy||recording||gesture||e.target.closest('button,input,label'))return;
    const resize=e.target.closest('.mtResize'),row=e.target.closest('.mtRow'),cell=e.target.closest('.mtClip');
    if(!row&&!e.target.closest('#mtRule'))return;
    pause();const i=Number(row?.dataset.row),j=Number(cell?.dataset.clip),base=pos;
    if(resize){
      resize.focus();gesture={resize,row,i,height:tracks[i].height,y:e.clientY};
    }else if(e.target.closest('#mtRule')){
      selection=null;pos=clamp(frameAt(e.clientX),0,duration());actions();analysis.refresh();return;
    }else if(!e.target.closest('.mtLane')){
      select(i,-1);analysis.refresh();return;
    }else{
      const at=clamp(frameAt(e.clientX),0,duration());
      const edge=e.target.dataset.edge;
      const old=i===ti?activeRange():null;
      if(cell&&e.target.closest('.mtClip strong')&&!edge){
        selection=null;pos=at;select(i,j);gesture={cell,i,j,x:e.clientX,old:tracks[i].clips[j].at,base:pos};
      }else{
        const anchor=old&&edge?old[edge==='a'?'b':'a']:e.shiftKey?(old?.a??pos):at;
        select(i,cell?j:tracks[i].clips.findIndex(c=>c.at<=at&&Regions.end(c)>at));
        gesture={selecting:true,i,base,anchor,old,x:e.clientX,edge};
        pos=Math.min(anchor,at);
        if(!edge)setRange(pos,Math.max(anchor,at));actions();
      }
    }
    gesture.pointer=e.pointerId;
    const capture=gesture.resize||(gesture.selecting&&cell)||sc;
    (capture.isConnected?capture:sc).setPointerCapture(e.pointerId);
    if(document.activeElement.matches('input,select'))document.activeElement.blur();
    e.preventDefault();analysis.refresh();
  }
  sc.onpointerdown=point;
  sc.onpointerleave=PointerTime.hide;
  function extend(g,e){
    if(!g.edge&&Math.abs(e.clientX-g.x)<2&&!g.moved)return;
    g.moved=true;
    const rect=sc.getBoundingClientRect();
    if(e.clientX>rect.right-12)sc.scrollLeft+=18;
    else if(e.clientX<rect.left+$('.mtCorner').offsetWidth+12)sc.scrollLeft-=18;
    const at=clamp(frameAt(e.clientX),0,duration());
    pos=Math.min(g.anchor,at);setRange(pos,Math.max(g.anchor,at));actions();
  }
  sc.onpointermove=e=>{
    const g=gesture;
    if(!g){hover(e);return;}
    if(g.pointer!==e.pointerId)return;
    if(g.selecting){extend(g,e);hover(e);return;}
    PointerTime.hide();
    if(g.resize){
      g.value=clamp(Math.round(g.height+e.clientY-g.y),68,640);g.row.style.height=g.value+'px';
      g.row.classList.toggle('short',g.value<136);g.row.classList.toggle('tiny',g.value<100);
      g.resize.setAttribute('aria-valuenow',g.value);return;
    }
    const dx=e.clientX-g.x;
    const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest('.mtRow');
    const to=hit?+hit.dataset.row:g.i;
    if(Math.abs(dx)<3&&to===g.i&&!g.moving)return;
    g.moving=true;g.to=to;
    const last=WaveMix.MAX-size(tracks[g.i].clips[g.j].parts);
    g.at=clamp(g.old+Math.round(dx/pps*RATE),0,last);
    g.cell.classList.add('moving');
    g.cell.style.transform='translate('+((g.at-g.old)/RATE*pps)+'px,'+(rows.children[to].offsetTop-rows.children[g.i].offsetTop)+'px)';
    pos=clamp(g.base+g.at-g.old,0,WaveMix.MAX);clock();
  };
  function release(e,cancel){
    const g=gesture;if(!g||g.pointer!==e.pointerId)return;gesture=null;
    if(cancel){pos=g.base??pos;if(g.selecting)selection=g.old;draw();return;}
    if(g.selecting){
      if(g.moved||Math.abs(e.clientX-g.x)>=2)extend(g,e);
      actions();analysis.refresh();hover(e);return;
    }
    if(g.resize)setHeight(g.i,g.value??g.height);
    else if(g.moving)edit(next=>{
      const c=next[g.i].clips.splice(g.j,1)[0];c.at=g.at;
      ti=g.to;ci=next[ti].clips.push(c)-1;
    });
  }
  sc.onpointerup=e=>release(e,false);sc.onpointercancel=sc.onlostpointercapture=e=>release(e,true);
  sc.ondblclick=e=>{
    if(busy||recording)return;
    const row=e.target.closest('.mtRow'),cell=e.target.closest('.mtClip');
    if(row&&e.target.closest('.mtResize'))setHeight(+row.dataset.row,176);
    else if(cell){select(+row.dataset.row,+cell.dataset.clip);pos=current().at;setRange(pos,Regions.end(current()));actions();analysis.refresh();}
  };
  sc.onscroll=()=>{PointerTime.hide();renderVisible();};
  new ResizeObserver(()=>{if(!el.hidden)draw();}).observe(sc);
  rows.oninput=e=>{if(e.target.type==='range')readout(e.target);};
  rows.onchange=e=>{
    const input=e.target,k=input.dataset.field,i=+input.closest('.mtRow').dataset.row;
    if(!['name','pan','volume'].includes(k)||busy||recording)return;
    const resume=!!playing;
    edit(next=>next[i][k]=k==='name'?clean(input.value,tracks[i].name):+input.value,true);
    if(resume)playMix().catch(showError);
  };
  function fx(i){
    const t=tracks[i],range=i===ti?activeRange():null;
    const first=range?.a??Math.min(...t.clips.map(c=>c.at)),last=range?.b??WaveMix.extent([t]);
    const before=Regions.copy(t.clips,first,last);
    if(!before.clips.length){notice('Select audio on this track first.');return;}
    const d=dialog(range?'Selection effects':'Track effects','<p id="mtTarget"></p><label>Effect<select id="mtEffect">'+fxKeys.map(k=>'<option value="'+k+'">'+effects[k][0]+'</option>').join('')+
      '</select></label><div id="mtParams"></div>'+buttons(range?'Apply to selection':'Apply to track'),true);
    d.querySelector('.buttons').insertAdjacentHTML('afterbegin','<button class="outline" id="preview">'+svg('Play')+'Preview</button><div class="grow"></div>');
    $('#mtTarget').textContent=t.name+' · '+time(first)+' – '+time(last)+' · Preview this track';
    const choice=$('#mtEffect');
    const setup=()=>{if($('#curve'))drawCurve();$$('#mtParams input[type=range]').forEach(el=>{paintRange(el);if(el.closest('.eq'))el.previousElementSibling.textContent=el.value;});};
    choice.onchange=()=>{
      const k=choice.value,params=effects[k].slice(3);
      if(k==='parametric')for(const hz of [120,1000,6500])params.push(['Frequency (Hz)',20,20000,1,hz],['Gain (dB)',-18,18,.5,0],['Q',.1,10,.1,1]);
      $('#mtParams').innerHTML=k==='eq10'||k==='eq20'?eqWidget(k):params.map(parameter).join('');setup();
    };
    choice.onchange();
    d.oninput=e=>{
      if(e.target.closest('.param')){
        const [a,b]=e.target.parentElement.querySelectorAll('input');
        if(e.target===a)b.value=a.value;else a.value=b.value;
      }setup();
    };
    async function process(args,reserve,cancelled){
      const effect=choice.value;
      const clips=await Regions.process(before.clips,async parts=>{
        if(cancelled())throw Error('Cancelled');
        const p=reserve(await rpc('effect',{parts,effect,args}));
        if(cancelled())throw Error('Cancelled');
        return p;
      });
      return Regions.rendered(before,clips);
    }
    LiveEffects.attach(d,LiveEffects.lane(before),async(args,keep,cancelled)=>
      LiveEffects.lane(await process(args,keep,cancelled)),async args=>{
        aborted=false;
        try{
          const result=await work('Applying '+effects[choice.value][0]+'…',()=>process(args,x=>x,()=>aborted));
          if(!result||aborted)return;
          edit(next=>{next[i].clips=Regions.splice(t.clips,first,last,result);ti=i;ci=-1;});
          if(range){pos=first;setRange(first,first+result.length);actions();}
          d.close();
        }finally{collect();}
      });
  }
  async function rangeEdit(id,r){
    const t=tracks[ti],a=r?.a??pos,b=r?.b??pos;
    if(!t)return;
    const selected=r?Regions.copy(t.clips,a,b):null;
    if(id==='cut'||id==='copy'){copy=selected;actions();if(id==='copy'){notice('Copied '+time(b-a));return;}}
    let clips,nextPos=a,inserted=0;
    if(id==='paste'){
      clips=Regions.splice(t.clips,a,b,copy);inserted=copy.length;
    }else if(id==='trim'){
      if(!selected.clips.length)return notice('The selected range contains no audio.');
      clips=selected.clips;nextPos=0;
    }else if(id==='silence'){
      if(!selected.clips.length)return;
      aborted=false;
      try{
        const result=await work('Silencing selection…',()=>Regions.process(selected.clips,async parts=>{
          if(aborted)throw Error('Cancelled');
          return rpc('effect',{effect:'mute',args:[],parts});
        }));
        if(aborted){collect();return;}
        clips=Regions.splice(t.clips,a,b,{clips:result,length:b-a});inserted=b-a;
      }catch(e){collect();throw e;}
    }else clips=Regions.splice(t.clips,a,b);
    try{edit(next=>{next[ti].clips=clips;});}
    catch(e){collect();throw e;}
    pos=clamp(nextPos,0,duration());ci=-1;
    setRange(pos,Math.min(pos+inserted,duration()));select(ti,-1);analysis.refresh();focusTime();
  }
  async function action(id,i=ti){
    if(busy||gesture)return;
    if(recording){if(['record','stop','play'].includes(id))await finishRecording(false);else if(id==='discard')await finishRecording(true);clock();return;}
    if(id==='play')return playMix();
    if(id==='analysis')return analysis.toggle();
    PointerTime.hide();
    const resume=!!playing;pause();
    if(id==='leave')return leave();
    if(id==='theme'){applyTheme(!classicView());return draw();}
    if(id==='open')return importFiles();
    if(id==='save')return saveMix();
    if(id==='vocal')return VocalStudio.open();
    if(id==='export')return exportDialog();
    if(id==='record'){
      if(tracks.length>=64)throw Error('Remove a track before recording.');
      await startRecording();
      const tick=()=>{clock();if(recording){analysis.live(null,true);requestAnimationFrame(tick);}else analysis.refresh();};tick();return;
    }
    if(id==='clear'){if(await confirmReplace())reset([],'Untitled');return;}
    if(id==='demo'){try{add([await work('Opening practice clip…',()=>rpc('demo'))]);}finally{collect();}return;}
    if(id==='from')return fromSingle();
    if(id==='add'){edit(next=>{ti=next.length;ci=-1;next.push(lane('Audio '+(ti+1)));});sc.scrollTop=sc.scrollHeight;return;}
    if(id==='stop'||id==='home'){if(id==='home')selection=null;pos=activeRange()?.a??0;focusTime();analysis.refresh();return actions();}
    if(id==='unselect'){selection=null;actions();return;}
    if(id==='all'&&tracks[ti]?.clips.length){pos=0;setRange(0,WaveMix.extent([tracks[ti]]));actions();analysis.refresh();return;}
    if(['in','out','fit'].includes(id)){scale=id==='fit'?1:clamp(scale*(id==='in'?2:.5),1,256);draw();focusTime();return;}
    if(id==='undo'||id==='redo'){
      index=clamp(index+(id==='undo'?-1:1),0,history.length-1);tracks=history[index];ci=-1;changed();return;
    }
    if(id==='mute'||id==='solo'){edit(next=>next[i][id]=!next[i][id],true);if(resume)return playMix();return;}
    if(id==='fx')return fx(i);
    if(id==='fold')return setHeight(i,tracks[i].height<136?176:68);
    if(id==='remove')return edit(next=>{next.splice(i,1);ci=-1;});
    const r=activeRange();
    if(id==='paste'&&copy&&tracks.length)return rangeEdit(id,r);
    if(r&&['copy','cut','delete','silence','trim'].includes(id))return rangeEdit(id,r);
    const c=current();if(!c||r)return;
    if(id==='copy'||id==='cut'){copy={clips:[{...c,at:0}],length:size(c.parts)};actions();if(id==='copy')return;}
    if(id==='delete'||id==='cut')return edit(next=>{next[ti].clips.splice(ci,1);ci=-1;});
    if(id==='split'){
      const n=pos-c.at,len=size(c.parts);if(n<=0||n>=len)return;
      edit(next=>{
        next[ti].clips.splice(ci,1,{...c,parts:segment(c.parts,0,n)},{...c,at:pos,parts:segment(c.parts,n,len)});ci++;
      });
    }
  }
  const run=(id,i)=>action(id,i).catch(showError);
  el.onclick=e=>{
    const b=e.target.closest('[data-m]');if(!b)return;
    const row=b.closest('.mtRow');run(b.dataset.m,row?+row.dataset.row:undefined);
  };
  document.addEventListener('keydown',e=>{
    if(el.hidden||$('#modal').open||busy)return;
    e.stopImmediatePropagation();
    const k=e.key.toLowerCase(),r=e.target.closest('.mtResize'),c=e.target.closest('.mtClip');
    const divider=e.target.closest('.analysisResize');
    if(divider&&['arrowup','arrowdown'].includes(k)){
      divider.onkeydown(e);return;
    }
    if(r&&['arrowup','arrowdown'].includes(k)&&!recording){
      e.preventDefault();const i=+r.closest('.mtRow').dataset.row;
      setHeight(i,tracks[i].height+(k==='arrowup'?-12:12));rows.children[i].querySelector('.mtResize').focus();return;
    }
    if(!recording&&c&&k==='enter'){select(+c.closest('.mtRow').dataset.row,+c.dataset.clip);pos=current().at;actions();return;}
    if(e.target.matches('input,select'))return;
    const id=e.ctrlKey||e.metaKey?({z:e.shiftKey?'redo':'undo',y:'redo',s:e.shiftKey?'export':'save',o:'open',c:'copy',v:'paste',x:'cut',a:'all',t:'trim',m:'silence'})[k]:
      ({' ':'play',s:'split',delete:'delete',backspace:'delete',home:'home',r:'record',escape:recording?'discard':activeRange()?'unselect':'stop'})[k];
    if(id){e.preventDefault();if(!e.repeat)run(id);}
    else if((k==='arrowright'||k==='arrowleft')&&!recording){
      e.preventDefault();pause();selection=null;pos=clamp(pos+(k==='arrowleft'?-1:1)*(e.shiftKey?480:4800),0,duration());actions();focusTime();analysis.refresh();
    }
  },true);
  $('#mtSwitch').onclick=()=>enter();
  function vocalTarget(){
    pause();
    const i=ti,t=tracks[i],range=activeRange();
    const bed=(rows,at,length)=>({length,read:async(a,b)=>(await WaveMix.render(rows,at+a,at+b,read,segment)).pcm});
    const base={recordAt:pos,canRecord:tracks.length<64,
      recordBed:duration()>pos?bed(tracks,pos,duration()-pos):null};
    if(!t?.clips.length)return base;
    const a=range?.a??Math.min(...t.clips.map(c=>c.at)),b=range?.b??WaveMix.extent([t]);
    const before=Regions.copy(t.clips,a,b);
    if(!before.clips.length)return base;
    const others=tracks.filter((row,index)=>index!==i&&row.clips.length);
    return {...base,scope:range?'Selection':'Track',name:t.name,voice:LiveEffects.lane(before),
      groups:before.clips.map(c=>c.parts),from:a,offset:pos>=a&&pos<b?pos-a:0,
      levels:WaveMix.gains({...t,mute:false},false),
      bed:others.length?bed(others,a,b-a):null,
      commit:results=>{
        const clips=before.clips.map((c,j)=>({...c,parts:[results[j]]}));
        edit(next=>{next[i].clips=Regions.splice(t.clips,a,b,{...before,clips});ti=i;ci=-1;});
        if(range){pos=a;setRange(a,b);actions();}
      }};
  }
  return {enter,leave,takeView,retain,isProject,openProject,importFiles,action,exportMix,vocalTarget,
    previewMeter:()=>analysis.live(null,true),refreshMeter:analysis.refresh,
    get active(){return !el.hidden;},get dirty(){return dirty();},
    cancel(){aborted=true;},addRecording(part){add([{name:'Recording',part,at:pos}]);}};
})();

