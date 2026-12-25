const ASSETS=["DEPENDENCIES.json", "GPL-3.0.txt", "Lucide.txt", "Opus.txt", "Practice.flac", "RNNoise.txt", "RubberBand.txt", "Rust-notices.txt", "browser.js", "classic.css", "editor.js", "effects.js", "engine.wasm", "export.js", "ffmpeg-core.bin", "ffmpeg-core.js", "icons.js", "index.html", "inspect.js", "live.js", "logo-blue.svg", "logo.svg", "long.js", "mix.js", "multitrack.css", "multitrack.js", "native.js", "native.wasm", "opus.js", "opus.wasm", "platform.js", "record-view.js", "recorder.js", "regions.js", "sources.html", "style.css", "ui.js", "vocal-audio.js", "vocal-dsp.js", "vocal.css", "vocal.js", "wave.js", "worker.js"],REVISION='d69bad0ce65d8551';
'use strict';
const prefix='wavecut-static:'+self.registration.scope+':', name=prefix+REVISION;
const base=self.registration.scope;
self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(c=>c.addAll(ASSETS))));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==name)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=e.request.url===base?base+'index.html':e.request.url;
  if(!ASSETS.some(asset=>base+asset===url))return;
  e.respondWith(caches.open(name).then(async c=>(await c.match(url))||fetch(e.request)));
});
