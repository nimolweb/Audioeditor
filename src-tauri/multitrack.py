"""Stage the same multitrack workspace on Tauri and Web. Keep 1.2.2 intact."""
from pathlib import Path
import shutil

def stage(site):
    for name in ("vocal.js","vocal-audio.js","vocal-dsp.js","vocal.css","export.js","record-view.js","regions.js","live.js","inspect.js","mix.js","multitrack.js","multitrack.css"):
        shutil.copyfile(Path(__file__).with_name(name),site/name)
    def hook(name,a,b):
        p=site/name
        text=p.read_text(encoding="utf8")
        if text.count(a)!=1: raise ValueError("Review multitrack hook "+a)
        p.write_text(text.replace(a,b),encoding="utf8")
    hook("index.html",'</head>', '<link rel="stylesheet" href="multitrack.css">\n<script src="export.js" defer></script>\n<script src="mix.js" defer></script>\n<script src="regions.js" defer></script>\n<script src="live.js" defer></script>\n<script src="inspect.js" defer></script>\n<script src="record-view.js" defer></script>\n<script src="multitrack.js" defer></script>\n<link rel="stylesheet" href="vocal.css">\n<script src="vocal-dsp.js" defer></script>\n<script src="vocal-audio.js" defer></script>\n<script src="vocal.js" defer></script>\n</head>')
    hook("index.html",'<button id="panelToggle"', '<button class="vsLaunch" data-act="vocal" title="Vocal Studio" aria-label="Vocal Studio"></button>\n  <button id="mtSwitch" title="Open the multitrack editor">Multitrack</button>\n  <button id="panelToggle"')
    # Send 2048 stereo frames per message for ~43 ms waveform updates.
    hook("recorder.js","new Float32Array(16384)","new Float32Array(4096)")
    hook("wave.js","wave.onwheel=e=>{","wave.onwheel=e=>{\n  if(recording)return;")
    hook("wave.js","function showPosition(){","function showPosition(){\n  if(recording?.view)return;")
    hook("platform.js","pcm peaks recStart", "openTracks dropTracks pcm peaks recStart")
    hook("editor.js","if(preview)keep.add(preview.id);","if(preview)keep.add(preview.id);\n  window.Multi?.retain(keep);window.LiveEffects?.retain(keep);")
    hook("editor.js","data:saved===timeline[pointer]?", "data:!window.Multi?.dirty&&saved===timeline[pointer]?")
    hook("editor.js","function load(doc){","function load(doc){\n  if(window.Multi?.isProject(doc))return Multi.openProject(doc);")
    hook("editor.js","if(mode==='open'||!lengthFrames)load(doc);","if(window.Multi?.isProject(doc)||mode==='open'||!lengthFrames)await load(doc);")
    hook("editor.js","  if(!docName)docName='Recording.wav';","  if(window.Multi?.active)return Multi.addRecording(clip);\n  if(!docName)docName='Recording.wav';")
    hook("ui.js","if($('#preview'))$('#preview').innerHTML=", "if($('#preview')&&!window.LiveEffects?.active)$('#preview').innerHTML=")
    hook("ui.js","File:[['new'", "File:[['multitrack','Multitrack editor'],['new'")
    hook("ui.js","function allowed(a){","function allowed(a){\n  if(a==='multitrack'||a==='vocal')return !recording;")
    hook("ui.js","case 'export':stop(false);", "case 'vocal':return VocalStudio.open();\n    case 'multitrack':return Multi.enter();\n    case 'export':stop(false);")
    hook("ui.js","if(e.dataTransfer.files.length&&!$('#modal').open)dispatch('drop',e.dataTransfer.files[0]);",
         """if(e.dataTransfer.files.length&&!$('#modal').open){
      if(window.Multi&&(Multi.active||e.dataTransfer.files.length>1))Multi.importFiles([...e.dataTransfer.files]).catch(showError);
      else dispatch('drop',e.dataTransfer.files[0]);
    }""")
    hook("ui.js","if(a==='cancel'){native.", "if(a==='cancel'){window.VocalStudio?.cancel();window.Multi?.cancel();native.")

    # Pass explicit destinations so the FFT palette and scales match in both views.
    hook("wave.js","function drawSpectrogram(pcm){\n  const [g,w,h]=canvas($('#spectrumPlot'));",
        "function drawSpectrogram(pcm,plot=$('#spectrumPlot')){\n  const [g,w,h]=canvas(plot);")
    hook("wave.js","function classicCharts(freq,live){\n  const [g,w,h]=canvas($('#frequencyPlot'));",
        "function classicCharts(freq,live,plot=$('#frequencyPlot'),heat=$('#spectrumPlot')){\n  const [g,w,h]=canvas(plot);")
    hook("wave.js","if(!freq){canvas($('#spectrumPlot'));return;}","if(!freq){canvas(heat);return;}")
    hook("wave.js","const el=$('#spectrumPlot');","const el=heat;")
    hook("effects.js","Preview plays up to 10 seconds.","The selection loops until you stop preview.")
    hook("effects.js","  modal.oninput=e=>{\n    stop(false);","  modal.oninput=e=>{")
    # Keep the original dialog fields, shortcut effects and clipboard handling.
    p=site/"effects.js"
    text=p.read_text(encoding="utf8")
    a=text.index('  modal.onclose=()=>{if(running?.preview)')
    b=text.index('\n}\nfunction metadata()',a)
    text=text[:a]+"""  const input=segment(parts,a,b);
  const effect=args=>rpc('effect',{effect:key,args,parts:input,mix});
  async function commitEffect(args){
    const clip=await work('Applying effect…',()=>effect(args));
    if(!clip)return;
    modal.close();
    if(!docName)docName='Untitled.wav';
    replace(name,a,b,[clip],selected()||key==='silence'||key==='mix');
  }
  if(canPreview){
    LiveEffects.attach(modal,LiveEffects.single(input),async(args,reserve)=>{
      const result=reserve(await effect(args));return LiveEffects.single([result]);
    },commitEffect);
  }else $('#apply').onclick=()=>{
    if(!busy&&!$$('.arg').some(x=>!x.value||!x.reportValidity()))commitEffect($$('.arg').map(e=>+e.value)).catch(showError);
  };"""+text[b:]
    a=text.index('function exportAudio(){')
    b=text.index('function tempoTools(){',a)
    text=text[:a]+"function exportAudio(){return WaveExport.single();}\n"+text[b:]
    p.write_text(text,encoding="utf8")

