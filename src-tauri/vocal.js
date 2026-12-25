'use strict';
window.VocalStudio=(()=>{
  const mark='<svg aria-hidden="true" class="vsMark" viewBox="0 0 28 28" fill="none"><rect x="9.5" y="2" width="9" height="15.5" rx="4.5" fill="#54e6ce"/><path d="M14 2a4.5 4.5 0 0 1 4.5 4.5V13a4.5 4.5 0 0 1-4.5 4.5Z" fill="#13ad9c"/><path d="M6.5 11.5V13a7.5 7.5 0 0 0 15 0v-1.5M14 21v4m-4 0h8M3 10v5m22-5v5" stroke="#41cfbe" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const {presets,fields}=VocalDSP,keys=Object.keys(fields),storage='wavecut.Audioeditor.vocal1';
  const tabs=[['Tone','SlidersHorizontal'],['Dynamics','Activity'],['Space & level','Waves']];
  const tips=[
    'Choose a phrase, then set the input before adjusting tone.',
    'Control peaks and sharp S sounds. Turn the expander down for soft endings.',
    'Add a little room or echo, then adjust the vocal output level.'
  ];
  const source=()=>Multi.active?Multi.vocalTarget():VocalAudio.single();
  for(const b of $$('[data-act="vocal"],[data-m="vocal"]'))b.innerHTML=mark+'<span>Vocal Studio</span>';
  // Keep modeling out of factory and user presets. The two switches are
  // independent of Original / Processed, which only changes audition routing.
  let mixEnabled=true,profile={...VocalDSP.model(),enabled:false};
  let savedMixes=[],choice=presets[0],settings={...choice.settings};
  try{
    const data=JSON.parse(localStorage.getItem(storage)||'[]');
    if(Array.isArray(data))for(const item of data.slice(0,24)){
      if(typeof item.name==='string'&&item.name.trim())savedMixes.push({name:item.name.slice(0,32),group:'My presets',description:'Saved on this device',settings:VocalDSP.validate(item.settings)});
    }
  }catch{}
  const html=`
  <section class="vmStrip" aria-label="Microphone modeling">
    <div class="vmHead">
      <div class="vmTitle"><span class="vmIcon">${mark}</span>Mic modeling
        <button id="vmOn" class="vmSwitch" role="switch" aria-label="Microphone modeling" title="Turn microphone modeling on or off"></button>
      </div>
      <small>Source · Samson Q2U</small>
    </div>
    <div class="vmRow">
      <div class="vmPick">
        <select id="vmModel" aria-label="Microphone profile" title="Choose a tonal profile inspired by a studio mic">
          <option value="">Original · Samson Q2U</option>
          ${VocalDSP.profiles.map(p=>'<option value="'+p.id+'">'+p.name+'</option>').join('')}
        </select>
        <small id="vmNote"></small>
      </div>
      <div class="vmDepth">
        <label for="vmAmount">Intensity <output id="vmPct"></output></label>
        <input type="range" id="vmAmount" min="0" max="100" step="1">
      </div>
      <button id="vmEdit" aria-controls="vmManual" title="Adjust microphone tone">${svg('SlidersHorizontal')} Shape</button>
    </div>
  </section>
  <div class="vsGrid">
    <div class="vsLibrary">
      <div class="vmTitle"><span class="vmIcon vmFaders">${svg('SlidersHorizontal')}</span>Vocal mixing
        <button id="vmMix" class="vmSwitch" role="switch" aria-label="Vocal mixing" title="Turn vocal mixing on or off"></button>
      </div>
      <div id="vmLibrary">
      <div class="vsCap">Presets <span id="vsCount"></span></div>
      <select id="vsGroup" aria-label="Filter vocal presets"><option value="">All styles</option>
        ${[...new Set(presets.map(p=>p.group)),'My presets'].map(n=>'<option>'+n+'</option>').join('')}
      </select>
      <div id="vsList" role="group" aria-label="Vocal presets"></div>
      </div>
    </div>
    <div class="vsPane">
      <div class="vsLine vsName" id="vmName">
        <div><strong id="vsName"></strong><small id="vsDetail"></small></div><div class="grow"></div>
        <button id="vsReset" title="Restore preset" aria-label="Restore preset">${svg('RotateCcw')}</button>
        <button id="vsSave">${svg('Save')} Save preset</button>
      </div>
      <div id="vsForm" class="vsLine" hidden><input type="text" id="vsCustom" maxlength="32" placeholder="Name your mix" aria-label="Preset name"><button id="vsSaveAs">Save</button><button id="vsForget">Remove</button><button id="vsDismiss" aria-label="Dismiss">${svg('X')}</button></div>
      <div class="vsDisplay">
        <div class="vsLine"><span class="vsCap">EQ curve</span><span id="vsReadout"></span><div class="grow"></div><div id="vsBar"><div id="vsMeter"></div></div><output id="vsPeak">−∞ dB</output></div>
        <canvas id="vsCanvas" aria-label="Frequency response and live vocal spectrum"></canvas>
      </div>
      <div id="vmManual" hidden>
        <div class="vsLine vmTools"><strong>Mic controls</strong><div class="grow"></div>
          <label title="Automatically balance the modeled microphone level against its input"><input id="vmMatch" type="checkbox"> Match level</label>
          <button id="vmReset" title="Reset microphone controls" aria-label="Reset microphone controls">${svg('RotateCcw')}</button>
        </div>
        <div id="vmSliders"></div>
        <div class="vsLine vsSub"><small>Shapes the Q2U sound before vocal mixing.</small><div class="grow"></div><button id="vmBack">Back to mix</button></div>
      </div>
      <div id="vmBypass" hidden>Both sections are off. Turn on mic modeling or vocal mixing to hear a change.</div>
      <div id="vmMixer">
      <div class="vsLine vsTabs">${tabs.map(([name,icon],i)=>'<button data-tab="'+i+'">'+svg(icon)+name+'</button>').join('')}</div>
      <div id="vsParameters"></div>
      <div class="vsLine vsSub"><small id="vsTip"></small><div class="grow"></div><button id="vsFit" title="Estimate the input trim from the first 12 seconds">${svg('Gauge')} Set input</button></div>
      </div>
    </div>
  </div>
  <div id="vsRecorder" hidden>
    <div class="vsLine"><select id="vsDevice" aria-label="Microphone"><option value="">Default microphone</option></select>
      <label><input id="vsMonitor" type="checkbox">Monitor · headphones only</label>
      <label id="vsBedLabel"><input id="vsBed" type="checkbox" checked>Play tracks</label><div class="grow"></div>
      <button id="vsStart" class="vsRed"><i></i>Start take</button>
    </div>
    <small id="vsRecInfo"></small>
  </div>
  <div class="vsLine vsFoot">
    <button id="vsListen">${svg('Play')} Preview</button>
    <button id="vsRecord" class="vsRed" title="Record a dry vocal"><i></i> Record</button>
    <output id="vsTime"></output>
    <div class="grow"></div>
    <div class="vsLine vsAB" aria-label="Vocal comparison">
      <button id="vsDry">Original</button><button id="vsWet">Processed</button>
    </div>
    <label id="vsMixLabel"><input type="checkbox" id="vsMix">In mix</label>
    <div class="grow"></div>
    <button data-close id="vsCancel">Cancel</button>
    <button class="vsPrimary" id="vsApply">${svg('Check')} Apply</button>
  </div>`;
  function open(){
    if(recording||busy)return;
    stop(false);
    const d=dialog('',html);d.className='vs';
    const top=d.querySelector('h2'),x=top.querySelector('button');
    top.insertAdjacentHTML('afterbegin',mark+'Vocal Studio <span id="vsBadge">Q2U</span><div class="grow"></div><small id="vsTarget"></small>');
    let target=source(),tab=0,stream,original=false,locked=false,closed=false,take=null,frame,lastPaint=0;
    const list=$('#vsList'),group=$('#vsGroup'),mix=$('#vsMix'),mic=$('#vsDevice'),monitor=$('#vsMonitor'),bed=$('#vsBed');
    const vmOn=$('#vmOn'),vmMix=$('#vmMix'),vmSelect=$('#vmModel'),vmAmount=$('#vmAmount');
    let shaping=false;
    const patch=()=>({...settings,mixEnabled,mic:{...profile}});
    const processing=()=>mixEnabled||profile.enabled&&profile.amount>0;
    function updateStudio(){
      original=false;
      stream?.update(patch());sync();
    }
    function syncSections(){
      const on=profile.enabled,edit=on&&(shaping||!mixEnabled);
      vmOn.setAttribute('aria-checked',String(on));
      vmMix.setAttribute('aria-checked',String(mixEnabled));
      vmSelect.value=on?profile.id:'';
      $('#vmNote').textContent=on?VocalDSP.profiles.find(p=>p.id===profile.id).detail:'Choose a mic to shape your sound';
      vmAmount.disabled=!on;vmAmount.value=profile.amount;paintRange(vmAmount);
      $('#vmPct').textContent=on?profile.amount+'%':'Off';
      $('#vmEdit').setAttribute('aria-pressed',String(edit));
      $('#vmEdit').disabled=!on||!mixEnabled;
      $('#vmManual').hidden=!edit;$('#vmBack').hidden=!mixEnabled;
      $('#vmMatch').checked=profile.match;
      $('#vmMixer').hidden=edit||!mixEnabled;
      $('#vmBypass').hidden=on||mixEnabled;
      $('#vmLibrary').inert=!mixEnabled;
      $('#vmName').inert=!mixEnabled;
      if(!mixEnabled)$('#vsForm').hidden=true;
      $('#vsApply').disabled||=!processing();
      $('#vsApply').title=processing()?'Apply the enabled sections':'Turn on processing before applying';
      $('#vsSave').title='Save vocal mixing settings only';
      $('#vsFit').disabled||=!mixEnabled;
    }
    function renderMic(){
      const root=$('#vmSliders');root.replaceChildren();
      const base=VocalDSP.model(profile.id);
      for(const [key,[label,low,high,step,unit]] of Object.entries(VocalDSP.micFields)){
        const row=document.createElement('div');row.className='vsParam';
        row.innerHTML='<label for="vm-'+key+'">'+label+'</label><input type="range" id="vm-'+key+'"><input type="number" aria-label="Mic '+label+' value"><span>'+unit+'</span>';
        const [,range,num]=row.children;
        for(const el of [range,num]){el.min=low;el.max=high;el.step=step;el.value=profile[key];}
        const move=value=>{
          profile[key]=+value;range.value=value;num.value=+value;paintRange(range);updateStudio();
        };
        range.oninput=()=>move(range.value);
        range.ondblclick=()=>move(base[key]);range.title='Double-click to reset';
        num.onchange=()=>move(num.value&&num.checkValidity()?+num.value:profile[key]);
        paintRange(range);root.append(row);
      }
    }
    function switchProfile(id){
      if(!id){profile.enabled=false;shaping=false;}
      else if(id===profile.id)profile.enabled=true;
      else{
        const {amount,match}=profile;
        profile={...VocalDSP.model(id),amount,match};
      }
      renderMic();updateStudio();
    }
    vmOn.onclick=()=>switchProfile(profile.enabled?'':profile.id);
    vmSelect.onchange=()=>switchProfile(vmSelect.value);
    vmMix.onclick=()=>{mixEnabled=!mixEnabled;shaping=false;updateStudio();};
    vmAmount.oninput=()=>{profile.amount=+vmAmount.value;updateStudio();};
    $('#vmEdit').onclick=()=>{shaping=!shaping;syncSections();};
    $('#vmMatch').onchange=e=>{profile.match=e.target.checked;updateStudio();};
    $('#vmReset').onclick=()=>{profile=VocalDSP.model(profile.id);renderMic();updateStudio();};
    $('#vmBack').onclick=()=>{shaping=false;syncSections();};
    renderMic();
    const changed=()=>keys.some(k=>settings[k]!==choice.settings[k]);
    const error=e=>{if(!closed&&e.message!=='Cancelled')showError(e);};
    const clear=()=>{$('#dialogError').hidden=true;};
    const lock=on=>{
      locked=on;
      d.querySelector('.vmStrip').inert=d.querySelector('.vsGrid').inert=on;
      for(const b of [x,$('#vsCancel'),$('#vsApply'),$('#vsRecord'),$('#vsListen'),$('#vsStart'),$('#vsFit')])b.disabled=on;
      if(!on)sync();
    };
    function sync(){
      const empty=!target.voice?.length;
      $('#vsTarget').textContent=empty?'Ready to record':target.name+'  ·  '+target.scope+'  ·  '+time(target.voice.length);
      $('#vsTarget').title=$('#vsTarget').textContent;
      $('#vsListen').disabled=$('#vsApply').disabled=$('#vsFit').disabled=locked||!!take||empty;
      $('#vsStart').disabled=locked||!target.canRecord;
      $('#vsListen').innerHTML=stream&&!take?svg('Square')+' Stop':svg('Play')+' Preview';
      $('#vsRecord').hidden=!!take;
      $('#vsCancel').disabled=x.disabled=locked||!!take;
      $('#vsMixLabel').hidden=!target.bed||!!take;
      $('#vsBedLabel').hidden=!target.recordBed;
      mic.disabled=!!take;bed.disabled=!!take;
      $('#vsDry').setAttribute('aria-pressed',String(original));
      $('#vsWet').setAttribute('aria-pressed',String(!original));
      $('#vsName').textContent=choice.name+(changed()?' *':'');
      $('#vsDetail').textContent=choice.description;
      $('#vsForget').hidden=choice.group!=='My presets';
      $('#vsReadout').textContent=take?'Recording dry':stream?'Live vocal':'';
      $('#vsStart').innerHTML=take?svg('Square')+' Stop take':'<i></i> Start take';
      if(!stream)$('#vsTime').textContent=time((target.from||0)+(target.offset||0));
      if(!stream){$('#vsMeter').style.width='0';$('#vsPeak').textContent='−∞ dB';}
      syncSections();route();paint();
    }
    function route(){
      stream?.route(original,take?!!target.recordBed&&bed.checked:!!target.bed&&mix.checked,!take||monitor.checked,take?null:target.levels);
    }
    function paint(){if(!closed)VocalAudio.plot($('#vsCanvas'),patch(),stream,original);}
    function animate(now){
      if(!stream||closed)return;
      if(now-lastPaint>40){
        lastPaint=now;paint();
        $('#vsTime').textContent=time(take?take.frames:(target.from||0)+stream.position(target.voice.length));
      }
      frame=requestAnimationFrame(animate);
    }
    const observer=new ResizeObserver(paint);observer.observe($('#vsCanvas'));
    function endPreview(){
      cancelAnimationFrame(frame);stream?.close();stream=null;
      if(!closed)sync();
    }
    function failed(e){
      if(take){monitor.checked=false;route();error(e);}
      else{endPreview();error(e);}
    }
    function choose(p){
      choice=p;settings={...p.settings};original=false;shaping=false;
      stream?.update(patch());clear();renderList();renderFields();sync();
    }
    function renderList(){
      const prior=list.scrollTop;list.replaceChildren();
      const items=[...savedMixes,...presets].filter(p=>!group.value||group.value===p.group);
      $('#vsCount').textContent=items.length;
      for(const item of items){
        const b=document.createElement('button');b.type='button';b.title=item.description;
        b.setAttribute('aria-pressed',String(item===choice));
        const badge=item.group==='My presets'?svg('Save'):String(presets.indexOf(item)+1).padStart(2,'0');
        b.innerHTML='<span>'+badge+'</span><span></span>'+(item===choice?svg('Check'):'');
        b.children[1].textContent=item.name;b.onclick=()=>choose(item);list.append(b);
      }
      if(!items.length)list.textContent='Save a mix to use it here.';
      list.scrollTop=prior;
    }
    function change(k,value){
      settings[k]=+value;
      const r=$('#vs-'+k);
      if(r){r.value=value;paintRange(r);r.nextElementSibling.value=+value;}
      original=false;stream?.update(patch());sync();
    }
    function renderFields(){
      for(const b of d.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(+b.dataset.tab===tab));
      $('#vsTip').textContent=tips[tab];$('#vsFit').hidden=tab!==0;
      const pane=$('#vsParameters');pane.replaceChildren();
      for(const k of keys.slice(tab*6,tab*6+6)){
        const [label,lo,hi,step,unit]=fields[k],row=document.createElement('div');
        row.className='vsParam';
        row.innerHTML='<label for="vs-'+k+'">'+label+'</label><input id="vs-'+k+'" type="range"><input type="number" aria-label="'+label+' value"><span>'+unit+'</span>';
        const [,range,num]=row.children;
        for(const el of [range,num]){el.min=lo;el.max=hi;el.step=step;el.value=settings[k];}
        range.oninput=()=>change(k,+range.value);
        num.onchange=()=>{
          if(!num.value||!num.checkValidity()){num.value=settings[k];return;}
          change(k,+num.value);
        };
        range.title='Double-click to reset';range.ondblclick=()=>change(k,choice.settings[k]);
        paintRange(range);pane.append(row);
      }
    }
    async function preview(){
      if(locked||take)return;
      if(stream){endPreview();return;}
      lock(true);clear();
      try{
        await VocalAudio.engine();if(closed)return;
        stream=VocalAudio.sound(patch(),failed);route();
        stream.schedule(target.voice,target.bed,target.offset);
        frame=requestAnimationFrame(animate);
      }catch(e){endPreview();error(e);}finally{lock(false);}
    }
    async function devices(){
      const info=$('#vsRecInfo');
      info.textContent=target.canRecord?(Multi.active?'Records a new dry track from '+time(target.recordAt)+'.':'Appends a dry take to the end of the single track.')+' Select the Q2U as your input.':'Remove a track before recording.';
      try{
        const devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput'&&d.deviceId&&d.label);
        if(closed||take||locked)return;
        const previous=mic.value;mic.length=1;
        for(const device of devices)mic.add(new Option(device.label,device.deviceId));
        mic.value=devices.find(d=>d.deviceId===previous)?.deviceId||devices.find(d=>/Q2U/i.test(d.label))?.deviceId||'';
      }catch{}
    }
    async function record(){
      if(locked||take||!target.canRecord)return;
      endPreview();clear();lock(true);
      try{
        await VocalAudio.engine();
        stream=VocalAudio.sound(patch(),failed);
        const backing=bed.checked&&target.recordBed;
        const first=backing?stream.buffer(await backing.read(0,Math.min(2*RATE,backing.length))):null;
        if(closed){endPreview();return;}
        await startRecording(mic.value);
        if(!recording)throw Error('Unable to start recording.');
        take=recording;take.vocalFinish=finish;
        route();stream.mic(take.input);
        if(backing)stream.schedule(null,backing,0,first);
        frame=requestAnimationFrame(animate);
        $('#vsRecInfo').textContent='Recording dry · '+(take.stream.getAudioTracks()[0]?.label||'Microphone');
      }catch(e){if(take){lock(false);await finish();}else endPreview();error(e);}
      finally{lock(false);}
    }
    async function finish(discard=false){
      if(locked||!take)return;
      lock(true);endPreview();
      try{
        await finishRecording(discard);
        target=source();mix.checked=!!target.bed;
        $('#vsRecorder').hidden=true;original=false;
        $('#vsTip').textContent='Dry take saved in the editor. Preview a preset, then apply or close.';
      }catch(e){error(e);}
      finally{take=null;lock(false);}
    }
    group.onchange=()=>{list.scrollTop=0;renderList();};
    for(const b of d.querySelectorAll('[data-tab]'))b.onclick=()=>{tab=+b.dataset.tab;renderFields();};
    $('#vsReset').onclick=()=>choose(choice);
    $('#vsDry').onclick=()=>{original=true;sync();};$('#vsWet').onclick=()=>{original=false;sync();};
    $('#vsListen').onclick=preview;mix.onchange=monitor.onchange=route;
    $('#vsRecord').onclick=()=>{
      const panel=$('#vsRecorder');panel.hidden=!panel.hidden;
      if(!panel.hidden){devices();panel.scrollIntoView({block:'nearest'});}
    };
    $('#vsStart').onclick=()=>take?finish():record();
    $('#vsFit').onclick=async()=>{
      clear();lock(true);
      try{
        const a=target.offset,n=Math.min(target.voice.length,a+12*RATE),pcm=new Float32Array((n-a)*2);
        for(let i=a;i<n;i+=2*RATE)pcm.set(await target.voice.read(i,Math.min(i+2*RATE,n)),(i-a)*2);
        change('input',VocalDSP.suggest(pcm));
        $('#vsTip').textContent='Input adjusted from this phrase. Check loud notes before applying.';
      }catch(e){error(e);}finally{lock(false);}
    };
    $('#vsApply').onclick=async()=>{
      if(locked||take||!processing())return;
      endPreview();lock(true);clear();
      try{
        if(await VocalAudio.apply(target,patch())){d.close();notice('Vocal Studio applied · Undo restores the original');}
      }catch(e){error(e);}finally{lock(false);}
    };
    const form=$('#vsForm'),custom=$('#vsCustom');
    $('#vsSave').onclick=()=>{form.hidden=false;custom.value=choice.group==='My presets'?choice.name:'';custom.focus();};
    $('#vsDismiss').onclick=()=>{form.hidden=true;};
    function save(remove=false){
      const name=remove?choice.name:custom.value.trim();
      if(!name){custom.focus();return;}
      const item={name,settings:{...settings},group:'My presets',description:'Saved on this device'};
      const next=savedMixes.filter(p=>p.name!==name);
      if(!remove)next.unshift(item);
      if(next.length>24){error(Error('Remove a saved preset first.'));return;}
      try{localStorage.setItem(storage,JSON.stringify(next));}catch{error(Error('Local preset storage is unavailable.'));return;}
      savedMixes=next;form.hidden=true;group.value=remove?'':'My presets';choose(remove?presets[0]:item);
    }
    $('#vsSaveAs').onclick=()=>save();$('#vsForget').onclick=()=>save(true);
    custom.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();save();}};
    d.oncancel=e=>{if(locked||take)e.preventDefault();};
    d.onclose=()=>{closed=true;observer.disconnect();endPreview();d.oncancel=null;};
    mix.checked=!!target.bed;
    renderList();renderFields();sync();
    if(!target.voice?.length){$('#vsRecorder').hidden=false;devices();}
  }
  return {open,cancel:VocalAudio.cancel};
})();
