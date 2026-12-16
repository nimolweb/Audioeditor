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
