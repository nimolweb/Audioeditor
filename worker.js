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
// A worker owns exactly one render. Never map an entire long input into WASM.
const CHUNK=1024*1024,DISK_LIMIT=12*1024*1024*1024;
let output=null,percent=-1;
function progress(ratio){
  const n=Math.max(0,Math.min(99,Math.floor(ratio*100)));
  if(n>percent){percent=n;self.postMessage({progress:n});}
}
function reader(blob){
  const reader=new FileReaderSync();
  let start=-1,cache;
  return (pos,n)=>{
    if(pos>=blob.size)return new Uint8Array();
    if(start<0||pos<start||pos+n>start+cache.length){
      start=pos;
      const end=Math.min(blob.size,pos+Math.max(n,CHUNK));
      cache=new Uint8Array(reader.readAsArrayBuffer(blob.slice(pos,end)));
      check(cache.length===end-pos,'Could not read the complete source.');
    }
    return cache.subarray(pos-start,pos-start+n);
  };
}
function writer(handle,cap){
  let at=0,pending=0,size=0;
  const block=new Uint8Array(CHUNK);
  function flush(){
    if(!pending)return;
    check(handle.write(block.subarray(0,pending),{at})===pending,'Browser storage is full.');
    pending=0;
  }
  function write(data,pos=size){
    check(Number.isSafeInteger(pos)&&pos>=0&&pos+data.length<=cap,
      cap<DISK_LIMIT?'Export exceeds the target size.':'The temporary storage limit was reached.');
    if(pos!==at+pending)flush();
    for(let i=0;i<data.length;){
      if(!pending)at=pos+i;
      const amount=Math.min(data.length-i,block.length-pending);
      block.set(data.subarray(i,i+amount),pending);
      pending+=amount;i+=amount;
      if(pending===block.length)flush();
    }
    size=Math.max(size,pos+data.length);return data.length;
  }
  return {write,finish(){flush();handle.truncate(size);handle.flush();return size;}};
}
function mountFiles(fs,source,name){
  const read=reader(source);
  function node(path){
    fs.writeFile(path,new Uint8Array());
    return fs.lookupPath(path).node;
  }
  const input=node('input'),result=node(name);
  input.usedBytes=source.size;
  input.stream_ops={...input.stream_ops,read(stream,buf,offset,len,pos){
    const bytes=read(pos,len);
    buf.set(bytes,offset);return bytes.length;
  }};
  result.stream_ops={...result.stream_ops,write(stream,buf,offset,len,pos){
    const n=output.write(buf.subarray(offset,offset+len),pos);
    result.usedBytes=Math.max(result.usedBytes,pos+n);return n;
  }};
}
// Verify the 48 kHz movie and media clocks before discarding AAC end padding.
function decodedLength(blob,frames){
  const read=reader(blob);
  if(frames%1024||text.decode(read(4,8))!=='ftypM4A ')return frames;
  function child(parent,type){
    if(!parent)return null;
    let pos=parent[0],end=parent[1],found;
    for(let i=0;i<64&&pos<end;i++){
      if(pos+8>end)return null;
      const a=read(pos,8),n=new DataView(a.buffer,a.byteOffset,8).getUint32(0);
      if(n<8||pos+n>end)return null;
      if(text.decode(a.subarray(4))===type){
        if(found)return null;
        found=[pos+8,pos+n];
      }
      pos+=n;
    }
    return pos===end?found:null;
  }
  function duration(box){
    if(!box||box[1]-box[0]<20)return;
    const a=read(box[0],20),v=new DataView(a.buffer,a.byteOffset,20);
    if(a[0]===0&&v.getUint32(12)===48000)return v.getUint32(16);
  }
  const movie=child([0,blob.size],'moov'),n=duration(child(movie,'mvhd'));
  return n>0&&n<frames&&frames-n<1024&&duration(child(child(child(movie,'trak'),'mdia'),'mdhd'))===n+1024?n:frames;
}
async function codec(bytes,args,name,metadata) {
  importScripts('ffmpeg-core.js');
  const url=new URL('ffmpeg-core.js',location.href).href;
  // The hosted build transfers a compressed copy of the same FFmpeg binary.
  const packed=await fetch('ffmpeg-core.bin');
  check(packed.ok && packed.body,'Could not load the audio engine. Reload the page and try again.');
  check(typeof DecompressionStream==='function','Use a current browser to load the audio engine.');
  const wasmBinary=await new Response(packed.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  check(wasmBinary.byteLength===32232419,'Incomplete audio engine. Reload the page and try again.');
  const ff=await self.createFFmpegCore({wasmBinary,mainScriptUrlOrBlob:url+'#'+btoa(JSON.stringify({wasmURL:url.replace(/js$/,'wasm')}))});
  if(output){
    mountFiles(ff.FS,bytes,name);
    ff.setProgress(({progress:ratio})=>{if(Number.isFinite(ratio))progress(ratio);});
  }else ff.FS.writeFile('input',bytes);
  ff.setTimeout(output?1800000:90000);
  const sidecar=metadata?['-map_metadata','0','-map_metadata','0:s:a:0','-map_chapters','-1','-f','ffmetadata','tags.txt']:[];
  ff.exec('-v','error','-max_alloc','67108864','-protocol_whitelist','file','-threads','1',...args,name,...sidecar);
  check(ff.ret===0,'Could not process this audio. Check the file, codec and settings.');
  const data=output?null:ff.FS.readFile(name);
  if(metadata){
    const tags=ff.FS.readFile('tags.txt');
    check(tags.length<=1048576,'Audio metadata is too large.');
    for(const line of text.decode(tags).split(/\r?\n/)){
      if(line.startsWith('['))break;
      const row=/^(title|artist|album|track|date|genre|comment)=(.*)$/i.exec(line);
      if(row)metadata[row[1].toLowerCase()]=row[2].replace(/\\([\\=;#])/g,'$1').slice(0,1024);
    }
  }
  if(output)return null;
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
    '-i','input','-map','0:a:0','-vn','-sn','-dn',...(output?[]:['-fs',String(MAX+65536)]),...raw],'decoded.pcm',tags);
  if(output)return {meta:{tags}};
  if(decoded.length%8192===0 && text.decode(bytes.subarray(4,12))==='ftypM4A '){
    const {instance:{exports:e}}=await WebAssembly.instantiate(await (await fetch('engine.wasm')).arrayBuffer());
    const p=e.reserve(bytes.length);
    check(p,'File exceeds the browser limit.');
    new Uint8Array(e.memory.buffer,p,bytes.length).set(bytes);
    const n=e.m4a_frames(decoded.length/8);
    if(n*8<decoded.length)return {bytes:decoded.slice(0,n*8),meta:{tags}};
  }
  return {bytes:decoded,meta:{tags}};
}
// Pack up to 25 Opus frames per page, with separate header and EOS pages.
async function opus(bytes,m) {
  const length=output?bytes.size:bytes.length;
  check(m.rate===48000&&length>0&&length%8===0,'Expected 48 kHz stereo PCM.');
  importScripts('opus.js');
  const mod=await wavecutOpus(),skip=mod._start_encoder(m.channels,m.bitrate*1000);
  check(skip>=0&&skip<960,'Unable to initialize Opus.');
  const pages=[],serial=crypto.getRandomValues(new Uint32Array(1))[0];
  let sequence=0,packets=[],lace=[],total=0;
  function add(packet,flags,pos){
    const segments=Math.floor(packet.length/255)+1;
    check(segments<=255,'Packet too large.');
    packets.push(packet.slice());total+=packet.length;
    for(let i=1;i<segments;i++)lace.push(255);
    lace.push(packet.length%255);
    if(!flags&&pos&&packets.length<25&&lace.length<=239)return;
    const page=new Uint8Array(27+lace.length+total),header=new DataView(page.buffer);
    page.set([79,103,103,83]);page[5]=flags;
    header.setUint32(6,pos,true);header.setUint32(14,serial,true);header.setUint32(18,sequence++,true);
    page[26]=lace.length;page.set(lace,27);
    let at=27+lace.length;for(const p of packets){page.set(p,at);at+=p.length;}
    let crc=0;
    for(const b of page){
      crc^=b<<24;
      for(let k=0;k<8;k++)crc=(crc<<1)^((crc&0x80000000)?0x04c11db7:0);
    }
    header.setUint32(22,crc>>>0,true);
    if(output)output.write(page);else pages.push(page);
    total=0;packets=[];lace=[];
  }
  const enc=new TextEncoder(),head=new Uint8Array(19),v=new DataView(head.buffer);
  head.set(enc.encode('OpusHead'));head[8]=1;head[9]=m.channels;
  v.setUint16(10,skip,true);v.setUint32(12,48000,true);
  add(head,2,0);
  const tags=['artist','title','date','album','genre','track','comment'].filter(k=>m.tags?.[k])
    .map(k=>enc.encode(k.toUpperCase()+'='+String(m.tags[k]).slice(0,1024)));
  const vendor=enc.encode('Wavecut'),info=new Uint8Array(16+vendor.length+tags.reduce((n,t)=>n+t.length+4,0));
  const view=new DataView(info.buffer);let offset=8;
  function field(n){view.setUint32(offset,n,true);offset+=4;}
  function value(b){field(b.length);info.set(b,offset);offset+=b.length;}
  info.set(enc.encode('OpusTags'));value(vendor);field(tags.length);tags.forEach(value);
  add(info,0,0);
  const read=output?reader(bytes):(pos,len)=>bytes.subarray(pos,pos+len),n=length/8;
  for(let i=0;i<n+skip;i+=960){
    const block=read(i*8,960*8);
    const src=new Float32Array(block.buffer,block.byteOffset,block.byteLength/4);
    mod.pcm.fill(0);
    if(m.channels===2)mod.pcm.set(src);
    else for(let j=0;j<src.length;j+=2)mod.pcm[j/2]=(src[j]+src[j+1])/2;
    if(output&&i%48000===0)progress(i/n);
    const count=mod._write_frame();
    check(count>0&&count<=mod.packet.length,'Opus encoding failed.');
    add(mod.packet.subarray(0,count),i+960>=n+skip?4:0,Math.min(i+960,n+skip));
  }
  if(output)return null;
  const out=new Uint8Array(pages.reduce((n,p)=>n+p.length,0));let pos=0;
  for(const p of pages){out.set(p,pos);pos+=p.length;}
  return out;
}
async function encode(bytes,m) {
  const codecs={wav:'pcm_s16le',wav24:'pcm_s24le',mp3:'libmp3lame',flac:'flac',m4a:'aac',ogg:'libvorbis',opus:null};
  const ext=m.format==='wav24'?'wav':m.format;
  check(Object.hasOwn(codecs,m.format)&&[1,2].includes(m.channels)&&[22050,32000,44100,48000].includes(m.rate)
    &&Number.isInteger(m.bitrate)&&m.bitrate>=32&&m.bitrate<=320,'Invalid export settings.');
  if(m.format==='opus')return opus(bytes,m);
  const args=[...raw,'-i','input','-ac',String(m.channels),'-ar',String(m.rate),'-c:a',codecs[m.format]];
  if(m.format==='m4a'&&m.rate===48000)args.push('-movie_timescale','48000','-f','ipod');
  if(m.format==='ogg')args.push('-q:a',String(Math.min(10,Math.max(0,(m.bitrate-64)/24))));
  if(['mp3','m4a'].includes(m.format))args.push('-b:a',m.bitrate+'k');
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
  let disk;
  try {
    if(message.sink){
      check(bytes.size>0&&bytes.size<=DISK_LIMIT,'File is empty or too large.');
      disk=await message.sink.createSyncAccessHandle();
      output=writer(disk,message.maxBytes||DISK_LIMIT);
    }
    const reply=await execute(message,bytes);
    if(output){
      let length=output.finish();
      check(length>0,'File was empty.');
      if(message.op==='decode'){
        check(length%8===0,'Invalid PCM length.');
        const actual=decodedLength(bytes,length/8)*8;
        if(actual<length){disk.truncate(actual);disk.flush();length=actual;}
      }
      disk.close();disk=null;
      self.postMessage({meta:reply.meta,length});
    }else self.postMessage(reply,[reply.bytes.buffer]);
  }catch(e){self.postMessage({error:e.message||'Audio processing failed.'});}
  finally{disk?.close();}
};
