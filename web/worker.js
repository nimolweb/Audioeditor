'use strict';
// One short-lived worker owns each expensive render, import or encode.
// Terminating a job drops its entire WASM heap without mutating the timeline.
const MAX=96*1024*1024, text=new TextDecoder();
function check(ok,why){if(!ok)throw new Error(why);}
async function rust(message,bytes) {
  const {instance:{exports:e}}=await WebAssembly.instantiate(await (await fetch('engine.wasm')).arrayBuffer());
  const json=new TextEncoder().encode(JSON.stringify(message));
  const p=e.reserve(bytes.byteLength),q=e.command(json.length);
  check(p&&q,'File or metadata exceeds the browser limit.');
  new Uint8Array(e.memory.buffer,p,bytes.byteLength).set(bytes);
  new Uint8Array(e.memory.buffer,q,json.length).set(json);
  const status=e.run(),result=new Uint8Array(e.memory.buffer,e.output(),e.size()).slice();
  if(status===99)throw Error('Audio editor — '+text.decode(result));
  return {status,result};
}
async function codec(bytes,args,name,metadata) {
  importScripts('ffmpeg-core.js');
  const url=new URL('ffmpeg-core.js',location.href).href;
  const ff=await self.createFFmpegCore({mainScriptUrlOrBlob:url+'#'+btoa(JSON.stringify({wasmURL:url.replace(/js$/,'wasm')}))});
  ff.FS.writeFile('input',bytes);
  ff.setTimeout(90000);
  const sidecar=metadata?['-map_metadata','0','-map_metadata','0:s:a:0','-map_chapters','-1','-f','ffmetadata','tags.txt']:[];
  ff.exec('-v','error','-max_alloc','67108864','-protocol_whitelist','file','-threads','1',...args,name,...sidecar);
  check(ff.ret===0,'Could not process this audio. Check the file, codec and settings.');
  const data=ff.FS.readFile(name);
  if(metadata){
    const tags=ff.FS.readFile('tags.txt');
    check(tags.length<=1048576,'Audio metadata is too large.');
    for(const line of text.decode(tags).split(/\r?\n/)){
      if(line.startsWith('['))break;
      const row=/^(title|artist|album|track|date|genre|comment)=(.*)$/i.exec(line);
      if(row)metadata[row[1].toLowerCase()]=row[2].replace(/\\([\\=;#])/g,'$1').slice(0,1024);
    }
  }
  check(data.length>0 && data.length<=MAX,'Decoded audio exceeds the 96 MiB limit or is empty.');
  return data;
}
const raw=['-f','f32le','-ar','48000','-ac','2'];
async function importFile(bytes,session) {
  if(session) {
    const {result}=await rust({op:'unpack'},bytes);
    const meta=JSON.parse(text.decode(result));
    return {bytes:bytes.slice(8+new DataView(bytes.buffer,bytes.byteOffset).getUint32(4,true)),meta};
  }
  const tags={};
  const decoded=await codec(bytes,['-format_whitelist','wav,mp3,flac,ogg,mov,mp4,m4a,3gp,3g2,mj2,aac,aiff,asf,matroska,webm',
    '-i','input','-map','0:a:0','-vn','-sn','-dn','-fs',String(MAX+65536),...raw],'decoded.pcm',tags);
  return {bytes:decoded,meta:{tags}};
}
async function encode(bytes,m) {
  const codecs={wav:'pcm_s16le',wav24:'pcm_s24le',mp3:'libmp3lame',flac:'flac',m4a:'aac',ogg:'libvorbis',opus:'libopus'};
  const ext=m.format==='wav24'?'wav':m.format;
  check(Object.hasOwn(codecs,m.format)&&[1,2].includes(m.channels)&&[22050,32000,44100,48000].includes(m.rate)
    &&[64,96,128,160,192,256,320].includes(m.bitrate),'Invalid export settings.');
  const args=[...raw,'-i','input','-ac',String(m.channels),'-ar',String(m.rate),'-c:a',codecs[m.format]];
  if(m.format==='opus')args.push('-application','audio','-compression_level','5','-f','ogg');
  if(m.format==='ogg')args.push('-q:a',String(Math.min(10,Math.max(0,(m.bitrate-64)/24))));
  if(['mp3','m4a','opus'].includes(m.format))args.push('-b:a',m.bitrate+'k');
  for(const key of ['artist','title','date','album','genre','track','comment'])
    if(m.tags?.[key])args.push('-metadata',key+'='+String(m.tags[key]).slice(0,1024));
  return codec(bytes,args,'result.'+ext);
}
async function special(bytes,m) {
  importScripts('native.js');
  const mod=await wavecutNative();
  const n=bytes.byteLength/8,voice=m.effect==='rnnoise',pitch=m.effect==='pitch'?2**(m.args[0]/12):1;
  const time=m.effect==='speed'?1/m.args[0]:1;
  const cap=voice?n:Math.ceil(n*time)+16384;
  check(cap*8<=MAX,'Choose a shorter selection for this processing speed.');
  const src=mod._malloc(n*8),dst=mod._malloc(cap*8);
  check(src&&dst,'Insufficient working memory.');
  mod.HEAPU8.set(bytes,src);
  const count=voice?mod._voice(src,n,dst,m.args[0]/100):mod._stretch(src,n,dst,cap,time,pitch);
  check(count>0&&count<=cap,'The requested effect could not be applied.');
  return mod.HEAPU8.slice(dst,dst+count*8);
}
async function execute(m,bytes) {
  if(m.op==='decode')return importFile(bytes,m.session);
  if(m.op==='export')return {bytes:await encode(bytes,m)};
  const {status,result}=await rust(m,bytes);
  if(status===0)return {bytes:result};
  if(status===3||m.effect==='pitch'||(m.effect==='speed'&&m.args[1]===1))return {bytes:await special(bytes,m)};
  check(status===2,'Invalid effect.');
  check(m.effect!=='speed'||bytes.length/m.args[0]<=MAX,'Result exceeds the browser limit.');
  const filter=text.decode(result);
  return {bytes:await codec(bytes,[...raw,'-i','input','-af',filter,'-fs',String(MAX+65536),...raw],'effect.pcm')};
}
self.onmessage=async({data:{message,bytes}})=>{
  try {
    const reply=await execute(message,bytes);
    self.postMessage(reply,[reply.bytes.buffer]);
  }catch(e){self.postMessage({error:e.message||'Audio processing failed.'});}
};
