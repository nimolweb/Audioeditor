"""Stage the same multitrack workspace on Tauri and Web. Keep 1.2.2 intact."""
from pathlib import Path
import shutil

def stage(site):
    for name in ("mix.js","multitrack.js","multitrack.css"):
        shutil.copyfile(Path(__file__).with_name(name),site/name)
    def hook(name,a,b):
        p=site/name
        text=p.read_text(encoding="utf8")
        if text.count(a)!=1: raise ValueError("Review multitrack hook "+a)
        p.write_text(text.replace(a,b),encoding="utf8")
    hook("index.html",'</head>', '<link rel="stylesheet" href="multitrack.css">\n<script src="mix.js" defer></script>\n<script src="multitrack.js" defer></script>\n</head>')
    hook("index.html",'<button id="panelToggle"', '<button id="mtSwitch" title="Open the multitrack editor">Multitrack</button>\n  <button id="panelToggle"')
    hook("platform.js","pcm peaks recStart", "openTracks dropTracks pcm peaks recStart")
    hook("editor.js","if(preview)keep.add(preview.id);","if(preview)keep.add(preview.id);\n  window.Multi?.retain(keep);")
    hook("editor.js","data:saved===timeline[pointer]?", "data:!window.Multi?.dirty&&saved===timeline[pointer]?")
    hook("editor.js","function load(doc){","function load(doc){\n  if(window.Multi?.isProject(doc))return Multi.openProject(doc);")
    hook("editor.js","if(mode==='open'||!lengthFrames)load(doc);","if(window.Multi?.isProject(doc)||mode==='open'||!lengthFrames)await load(doc);")
    hook("editor.js","  if(!docName)docName='Recording.wav';","  if(window.Multi?.active)return Multi.addRecording(clip);\n  if(!docName)docName='Recording.wav';")
    hook("ui.js","File:[['new'", "File:[['multitrack','Multitrack editor'],['new'")
    hook("ui.js","function allowed(a){","function allowed(a){\n  if(a==='multitrack')return !recording;")
    hook("ui.js","case 'export':stop(false);", "case 'multitrack':return Multi.enter();\n    case 'export':stop(false);")
    hook("ui.js","if(e.dataTransfer.files.length&&!$('#modal').open)dispatch('drop',e.dataTransfer.files[0]);",
         """if(e.dataTransfer.files.length&&!$('#modal').open){
      if(window.Multi&&(Multi.active||e.dataTransfer.files.length>1))Multi.importFiles([...e.dataTransfer.files]).catch(showError);
      else dispatch('drop',e.dataTransfer.files[0]);
    }""")
    hook("ui.js","if(a==='cancel'){native.", "if(a==='cancel'){window.Multi?.cancel();native.")
