"""Build an offline static application without editing the Windows source tree."""
import json, shutil, hashlib
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root=Path(__file__).resolve().parent
app=root.parent/"app"
site=root/"site"
if site.exists(): shutil.rmtree(site)
site.mkdir()
def write(name,s): (site/name).write_text(s,encoding="utf8")
def read(name): return (app/name).read_text(encoding="utf8")
def edit(s,pairs):
    for a,b in pairs:
        if s.count(a)!=1: raise ValueError(f"Review UI hook {a}")
        s=s.replace(a,b)
    return s

for name in ("icons.js","platform.js","wave.js","recorder.js","style.css","classic.css","logo.svg","logo-blue.svg","Practice.flac"):
    shutil.copy2(app/name,site)
for name in ("browser.js","worker.js","long.js"):
    shutil.copy2(root/name,site)
for f in (root/"vendor").iterdir():
    if f.suffix in (".wasm",".js",".txt"):shutil.copy2(f,site)
for name in ("ffmpeg-core.js","ffmpeg-core.wasm"):
    shutil.copy2(root/"node_modules/@ffmpeg/core/dist/umd"/name,site)
shutil.copy2(root/"target/wasm32-unknown-unknown/release/wavecut_web.wasm",site/"engine.wasm")
for name in ("GPL-3.0.txt","Lucide.txt","RNNoise.txt"):
    shutil.copy2(root.parent/"licenses"/name,site)
write("index.html",edit(read("index.html"),[
    ("default-src 'self';","default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self';"),
    ('<script src="editor.js"', '<script src="long.js" defer></script>\n<script src="browser.js" defer></script>\n<script src="editor.js"'),
    ('<script src="updates.js" defer></script>',''),
    ('<title>Wavecut</title>', '<title>Wavecut Web</title><link rel="icon" href="logo.svg">')]))
shared=read("editor.js").split("async function startRecording(){")[0]
# ResizeObserver can run before the deferred UI initialization in Firefox.
write("wave.js",edit(read("wave.js"),[
    ("new ResizeObserver(()=>{drawWave();", "new ResizeObserver(()=>{if(!$('#zoom'))return;drawWave();")]))
write("editor.js",edit(shared,[
    ("WavecutPlatform.webview(window.chrome&&window.chrome.webview)||WavecutPlatform.unavailable()","WavecutWeb.transport"),
    ("function floats(b64){","function floats(b64){\n  if(b64 instanceof Float32Array)return b64;"),
    ("clamp(+pos[2]||start,0,n)","clamp(+(pos[2]??start),0,n)")])+
    (root.parent/"src-tauri/capture.js").read_text().replace("Allow Wavecut microphone access in system privacy settings","Allow microphone access for this site in your browser and system privacy settings").replace("this webview","this browser"))
write("ui.js",edit(read("ui.js"),[
    ("Tools:[", "Tools:[['audioCheck','Check audio devices…'],"),
    ("case 'keys':", "case 'audioCheck':return audioCheck();\n    case 'keys':"),
    ("'demo','keys','tempo'", "'demo','keys','audioCheck','tempo'"),
    ("['url','Open from URL…'],",""),
    ("null,['updates','Check for Updates'],",""),
    ("['export','Export audio…','Ctrl+S']","['export','Export audio…','Ctrl+S'],null,['localSave','Save in this browser'],['localOpen','Open browser copy'],['localDelete','Remove browser copy']"),
    ("['url','classic','modern','updates']","['classic','modern','localOpen','localDelete']"),
    ("function allowed(a){","function allowed(a){\n  if(a==='url'||a==='updates')return false;"),
    ("case 'updates':return checkForUpdates();","case 'localSave':case 'localOpen':case 'localDelete':return WavecutWeb.local(a);"),
    ("A local audio editor for Windows.","Local processing only. Two hours requires about 2.8 GB of temporary storage per stereo track. Apply effects to selections of up to 4 min 22 s."),
    ("FFmpeg 7.1, WebView2 and Lucide icons. See the included licenses folder.","FFmpeg WebAssembly, Rubber Band and Lucide icons. Downloads are saved by your browser. Clear site data to remove local copies."),
    ('<button class="outline" id="aboutUpdates">Check for Updates</button>', '<button data-close>Close</button>'),
    ("$('#aboutUpdates').onclick=()=>{d.close();dispatch('updates');};",""),
    ("let action=e.ctrlKey?", "let action=(e.ctrlKey||e.metaKey)?")])+"\n"+(root.parent/"src-tauri/devices.js").read_text())
write("effects.js",edit(read("effects.js"),[
    ("saved=timeline[pointer];syncDirty();notice('Saved '+file);","notice('Download requested. Check your downloads for '+file);"),
    ("notice('Exported '+file);if(!partial){saved=timeline[pointer];syncDirty();}","notice('Download requested for '+file);")]))
import sys
sys.path.insert(0,str(root.parent/"src-tauri"))
from multitrack import stage
stage(site)
write("DEPENDENCIES.json",json.dumps({"npm":json.loads((root/"package-lock.json").read_text())["packages"],
    "rustLock":(root/"Cargo.lock").read_text(),"native":{"opus":"ddbe48383984d56acd9e1ab6a090c54ca6b735a6","rnnoise":"2e3c812c62c32b3ac486c3cd4f4894e6f57d45fd","rubberband":"1d95888bec3ae0a17c0c4af791810d5a63f6bc35"}},indent=2))
assets=sorted(p.name for p in site.iterdir() if p.suffix not in (".txt",".json"))
worker=(root/"sw.js").read_text()
ident=hashlib.sha256(worker.encode()+b''.join(hashlib.sha256((site/n).read_bytes()).digest() for n in assets)).hexdigest()[:16]
write("sw.js","const ASSETS="+json.dumps(assets)+",REVISION='"+ident+"';\n"+worker)
print("PASS staged offline assets",len(assets),ident)
out=root/"packages"
out.mkdir(exist_ok=True)
with ZipFile(out/"Wavecut-1.3.0-preview6-Web.zip","w",ZIP_DEFLATED,compresslevel=7) as z:
    for file in site.iterdir():z.write(file,"Wavecut-Web/"+file.name)
    z.write(root/"README.md","README.md")
    z.write(root/"serve.py","serve.py")
