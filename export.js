'use strict';
// Shared export settings. Sizes are decimal MB, with container overhead included.
const WaveExport=(()=>{
  const presets={
    voice:['Speech · smallest', 'opus',1,48],
    speech:['Speech · compatible', 'm4a',1,64],
    balanced:['Balanced · stereo', 'm4a',2,128],
    music:['Music · high quality', 'm4a',2,192],
    compact:['Music · compact', 'opus',2,96],
    archive:['Lossless · FLAC','flac',2,192],
    wav:['WAV · uncompressed','wav',2,192]
  };
  const formats={m4a:'M4A · AAC',opus:'Opus',flac:'FLAC',mp3:'MP3',ogg:'Ogg · Vorbis',wav:'WAV · 16-bit',wav24:'WAV · 24-bit'};
  const rates=[32,40,48,56,64,80,96,112,128,160,192,224,256,320];
  function plan({frames,format,channels,rate,bitrate,target}){
    const seconds=frames/48000,reference=seconds*192000;
    const lossless=['flac','wav24','wav'].includes(format);
    const overhead=format==='m4a'?1.55:format==='opus'?1.1:0.4;
    let maxBytes,warning='',error='';
    if(target!=null){
      maxBytes=Math.floor(target*1e6);
      if(!['m4a','opus'].includes(format)||!(target>=1&&target<=4000))error='Choose an AAC or Opus target from 1 to 4,000 MB.';
      else{
        const available=(maxBytes-32768)*.94*8/seconds/1000-overhead;
        bitrate=Math.min(channels===1?160:320,Math.floor(available));
        if(bitrate<32)error='This target is too small. Increase the size or shorten the range.';
      }
    }
    const bytes=lossless?seconds*rate*channels*(format==='wav'?2:3)+44:Math.ceil(seconds*(bitrate+overhead)*125+8192);
    if(!lossless){
      warning=channels===1?'Mono combines left and right. Best for speech.':'Compressed copy. Keep the original for editing.';
      if(bitrate<(channels===1?48:format==='opus'?96:128))
        warning=channels===1?'Low bitrate may soften speech. Listen before saving.':'Low bitrate for stereo music. Increase size or use mono for speech.';
    }else if(channels!==2||rate!==48000)warning='Changing channel count or sample rate changes the audio.';
    else warning=format==='flac'?'Lossless PCM compression. Size depends on the audio.':'Uncompressed PCM. Save a project to keep editable tracks.';
    return {bytes,maxBytes,bitrate,warning,error,savings:Math.round(100*(1-bytes/reference))||0};
  }
  function open({frames,selection,position,mix,send}){
    const options=obj=>Object.entries(obj).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
    const modal=dialog(mix?'Export mix':'Export audio',`
      <section id="uploadSettings">
        <label>Preset<select id="preset">${options(Object.fromEntries(Object.entries(presets).map(([k,v])=>[k,v[0]])))}<option value="custom">Custom</option></select></label>
        <label>Range<select id="scope"><option value="all">Entire ${mix?'mix':'audio'}</option><option value="part" ${selection?'':'disabled'}>Selection only</option></select></label>
        <label>Format<select id="type">${options(formats)}</select></label>
        <label>Channels<select id="channels"><option value="2">Stereo</option><option value="1">Mono</option></select></label>
        <label>Sample rate<select id="rate">${[48000,44100,32000,22050].map(x=>'<option value="'+x+'">'+x+' Hz</option>').join('')}</select></label>
        <label id="rateRow"><span id="bitLabel">Bit rate</span><select id="bitrate">${rates.map(x=>'<option value="'+x+'">'+x+' kbps</option>').join('')}</select></label>
        <label id="limitRow">Target size (MB)<input type="number" id="targetMB" min="1" max="4000" step="any" placeholder="Optional, e.g. 50"></label>
        <div class="estimate" aria-live="polite"><strong id="estSize"></strong><small id="outTime"></small><p id="qualityNote"></p></div>
        <label id="archiveRow"><input type="checkbox" id="alsoFlac">Also export a stereo FLAC master</label>
        <small id="sampleInfo"></small>
        <div class="buttons row"><button id="preview">Preview</button><button data-close>Cancel</button><button class="primary" id="apply">Export${mix?' mix':''}</button></div>
      </section>`);
    const preset=$('#preset'),channel=$('#channels'),type=$('#type'),rate=$('#rate'),bit=$('#bitrate'),target=$('#targetMB'),dual=$('#alsoFlac');
    const range=()=>$('#scope').value==='part'?selection:[0,frames];
    const excerpt=()=>{const [a,b]=range(),lo=position>=a&&position<b-48000?position:a;return [lo,Math.min(b,lo+480000)];};
    function reset(){
      const v=presets[preset.value];
      if(v){type.value=v[1];channel.value=v[2];bit.value=v[3];rate.value=48000;target.value='';}
    }
    function updateForm(e){
      if(e){
        stop(false);$('#dialogError').hidden=true;
        if(e.target===preset)reset();
        else if([type,channel,rate,bit,target].includes(e.target))preset.value='custom';
      }
      const format=type.value,compressed=['mp3','ogg','m4a','opus'].includes(format);
      const canLimit=['m4a','opus'].includes(format);
      rate.disabled=format==='opus';if(rate.disabled)rate.value=48000;
      $('#rateRow').hidden=!compressed;$('#limitRow').hidden=!canLimit;
      $('#archiveRow').hidden=!compressed;
      const [a,b]=range();
      const opt={format,channels:+channel.value,rate:+rate.value,bitrate:+bit.value};
      const p=plan({...opt,frames:b-a,target:canLimit&&(target.value!==''||target.validity.badInput)?+target.value:null});
      bit.disabled=!!p.maxBytes;
      $('#bitLabel').textContent=bit.disabled?'Auto · '+Math.max(0,p.bitrate)+' kbps':format==='ogg'?'Approx. quality':'Bit rate';
      bit.hidden=bit.disabled;
      $('#estSize').textContent=p.error?'Adjust target size':format==='flac'?'FLAC · variable size':'≈ '+(p.bytes/1e6).toFixed(p.bytes<1e6?2:1)+' MB';
      $('#outTime').textContent=time(b-a)+(format!=='flac'&&!p.error&&p.savings>0?' · '+p.savings+'% smaller than stereo WAV (16-bit)':'');
      $('#qualityNote').textContent=p.error||p.warning;
      $('#qualityNote').classList.toggle('warn',!!p.error||p.warning.startsWith('Low'));
      $('#sampleInfo').textContent='Preview encoded audio from '+time(excerpt()[0])+' · up to 10 s';
      $('#apply').disabled=$('#preview').disabled=!!p.error;
      return {...opt,bitrate:p.bitrate,...(p.maxBytes?{maxBytes:p.maxBytes}:{})};
    }
    preset.value=frames>48000*240?'balanced':'wav';reset();updateForm();
    modal.oninput=updateForm;
    modal.onclose=()=>{stop(false);preview=null;collect();};
    $('#preview').onclick=async()=>{
      if(busy)return;
      if(running?.preview){stop(false);return;}
      try{
        await initAudio();
        const {maxBytes,...options}=updateForm();
        const sample=await send({...options,preview:true},...excerpt());
        if(sample&&modal.open){preview=sample;await play([sample]);}else collect();
      }catch(e){showError(e);}
    };
    $('#apply').onclick=async()=>{
      if(busy)return;
      const opt=updateForm(),bounds=range(),both=dual.checked&&!$('#archiveRow').hidden;
      try{
        const file=await send(opt,...bounds);
        if(!file)return;
        const done=platform.kind==='tauri'?'Exported ':'Download requested for ';
        if(both){
          const master={format:'flac',channels:2,rate:48000,bitrate:192};
          const saveMaster=async()=>{
            const extra=await send(master,...bounds);
            modal.close();notice(done+file+(extra?' and '+extra:' · FLAC cancelled'));
          };
          if(platform.kind==='tauri')await saveMaster();
          else{
            $('#uploadSettings').innerHTML='<p>Upload copy requested. Save the lossless master separately to allow the second download.</p><div class="row buttons"><button id="skipMaster">Close</button><button class="primary" id="masterSave">Download FLAC</button></div>';
            modal.oninput=null;$('#skipMaster').onclick=()=>modal.close();$('#masterSave').onclick=()=>saveMaster().catch(showError);
          }
        }else{modal.close();notice(done+file);}
      }catch(e){showError(opt.maxBytes&&/limit|too large|target size/i.test(e.message)?Error('The encoded file exceeded the target or storage limit. Try a larger target or a lower manual bitrate.'):e);}
    };
  }
  function single(){
    open({frames:lengthFrames,selection:selected()?[start,end]:null,position:cursor,
      send:(opt,a,b)=>work(opt.preview?'Encoding preview…':'Exporting audio…',()=>rpc('export',{...opt,parts:segment(parts,a,b),tags,name:docName||'Audio'}))});
  }
  return {plan,open,single};
})();
if(typeof module!=='undefined')module.exports=WaveExport;
