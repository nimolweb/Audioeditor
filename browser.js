'use strict';
const WavecutWeb=(()=>{
  const clips=new Map(), MiB=1024**2, max=96*MiB, quota=192*MiB;
  let id=0, used=0, active, take=null, dirty=false, generation=0;
  function current(ticket){require(ticket===generation,'Cancelled');}
  function require(ok,message){if(!ok)throw Error(message);}
  function limit(n){require(Number.isSafeInteger(n)&&n>=0&&n<=max,'Process effects in selections of up to 4 min 22 s. Long recordings and uploads require local browser storage.');}
  function register(bytes){
    limit(bytes.byteLength);
    require(bytes.byteLength>0 && bytes.byteLength%8===0,'Invalid or empty audio.');
    require(used+bytes.byteLength<=quota,'Browser audio memory is full. Save and reopen the session to clear history.');
    const data=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
    for(const x of data)require(Number.isFinite(x),'Invalid audio samples.');
    used+=bytes.byteLength;
    clips.set(++id,data);
    return {id,start:0,length:data.length/2};
  }
  function attach(source){
    const length=source.blob.size/8;
    clips.set(++id,{...source,length:length*2});
    return {id,start:0,length};
  }
  function chunks(parts){
    require(Array.isArray(parts)&&parts.length<=65536,'Too many edits.');
    return parts.map(p=>{
      const a=clips.get(p.id);
      require(a&&Number.isSafeInteger(p.start)&&p.start>=0&&Number.isSafeInteger(p.length)&&p.length>0
        &&p.start+p.length<=a.length/2,'Selection is no longer available.');
      return {a,start:p.start,length:p.length};
    });
  }
  const slice=(a,start,length)=>a.blob?a.blob.slice(start*8,(start+length)*8):a.subarray(start*2,(start+length)*2);
  const audioBlob=parts=>new Blob(chunks(parts).map(({a,start,length})=>slice(a,start,length)));
  async function read(a,start,length){
    const window=slice(a,start,length);
    if(!a.blob)return window;
    const data=new Float32Array(await window.arrayBuffer());
    require(data.length===length*2,'Incomplete audio read. Check that the file is still available.');
    return data;
  }
  async function join(parts,ticket=generation){
    const source=chunks(parts),frames=size(parts);limit(frames*8);
    const out=new Float32Array(frames*2);
    let pos=0;
    for(const {a,start,length} of source){
      current(ticket);out.set(await read(a,start,length),pos);pos+=2*length;
    }
    current(ticket);return new Uint8Array(out.buffer);
  }
  async function peaks(parts,width){
    require(Number.isInteger(width)&&width>0&&width<=10000,'Invalid waveform width.');
    const frames=size(parts),result=new Float32Array(4*width);
    let pos=0;
    function push(i,l,h,r,s){
      const k=Math.floor((pos+i)*width/frames)*4;
      result[k]=Math.min(result[k],l);result[k+1]=Math.max(result[k+1],h);
      result[k+2]=Math.min(result[k+2],r);result[k+3]=Math.max(result[k+3],s);
    }
    for(const {a,start,length} of chunks(parts)){
      if(a.peaks&&frames/width>=LongAudio.bin)a.peaks.visit(start,length,push);
      else for(let i=0;i<length;i+=524288){
        const samples=await read(a,start+i,Math.min(524288,length-i));
        for(let j=0;j<samples.length;j+=2)push(i+j/2,samples[j],samples[j],samples[j+1],samples[j+1]);
      }
      pos+=length;
    }
    return result;
  }
  function report(ratio,label){
    const bar=$('#busy progress');bar.hidden=false;bar.value=Math.min(100,Math.round(100*ratio));
    $('#busy b').textContent=label+' · '+bar.value+'%';
  }
  async function index(blob){
    require(!active,'Wait for the previous edit.');
    let cancelled=false;active=()=>{cancelled=true;};
    try{return await LongAudio.inspect(blob,()=>cancelled,r=>report(r,'Reading waveform'));}
    finally{active=null;}
  }
  async function diskRender(message,blob,ticket=generation){
    const {handle,dispose}=await LongAudio.temp();
    try{
      current(ticket);
      const {meta,length}=await render({...message,sink:handle},blob);
      const file=await handle.getFile();
      current(ticket);
      require(file.size===length,'Incomplete local file. Check available storage.');
      return {blob:file,meta,dispose};
    }catch(e){await dispose();throw e;}
  }
  async function exportAudio(m,ticket=generation){
    const opts={...m,parts:undefined},frames=size(m.parts);
    if(m.preview)require(frames<=480000,'Preview up to 10 seconds.');
    if(frames*8>LongAudio.threshold&&navigator.storage?.getDirectory&&navigator.locks){
      const result=await diskRender(opts,audioBlob(m.parts));
      // Keep the file available while the browser drains the download.
      setTimeout(result.dispose,30*60*1000);
      return download(m,result.blob);
    }
    const input=await join(m.parts);current(ticket);
    const {bytes}=await render(opts,input);
    if(m.preview)return register((await render({op:'decode'},bytes)).bytes);
    if(m.maxBytes)require(bytes.length<=m.maxBytes,'Export exceeds the target size.');
    return download(m,bytes);
  }
  function render(message,bytes){
    require(!active,'Wait for the previous edit.');
    return new Promise((resolve,reject)=>{
      const w=new Worker('worker.js');
      const finish=(data,error)=>{
        w.terminate();clearTimeout(timer);active=null;
        if(error)reject(new Error(error));else resolve(data);
      };
      const timer=setTimeout(()=>finish(null,'Processing timed out.'),message.sink?1900000:120000);
      active=()=>finish(null,'Cancelled');
      w.onerror=e=>{e.preventDefault();finish(null,e.message||'Unable to start the local audio engine.');};
      w.onmessage=({data})=>{
        if(data.progress!==undefined){report(data.progress/100,message.op==='decode'?'Decoding audio':'Encoding audio');return;}
        finish(data,data.error);
      };
      try{w.postMessage({message,bytes},bytes.buffer?[bytes.buffer]:[]);}
      catch(error){finish(null,error.message);}
    });
  }
  function choose(){
    return new Promise(resolve=>{
      const el=document.createElement('input');
      el.type='file';
      el.accept='.wavecut,.wav,.flac,.mp3,.m4a,.aac,.mp4,.mov,.ogg,.opus,.aif,.aiff,.mkv,.webm,.wma';
      el.onchange=()=>resolve(el.files[0]);el.oncancel=()=>resolve(null);
      el.click();
    });
  }
  async function open(file,ticket=generation){
    if(!file)return null;
    const session=/\.wavecut$/i.test(file.name);
    require(file.size>0&&file.size<=LongAudio.limit+1048584,'File is empty or larger than the storage limit.');
    const canStream=navigator.storage?.getDirectory&&navigator.locks;
    if(session&&file.size>LongAudio.threshold){
      const {blob,meta}=await LongAudio.unpack(file);current(ticket);
      return {...meta,part:attach({blob,peaks:await index(blob)}),name:file.name};
    }
    if(!session&&file.size>1024*1024&&canStream)return openLong(file);
    require(file.size<=max+1048584,'Long files require a browser with local storage enabled.');
    const raw=new Uint8Array(await file.arrayBuffer());current(ticket);
    try{
      const {bytes,meta}=await render({op:'decode',session},raw);
      return {part:register(bytes),name:file.name,tags:meta?.tags||{},positions:meta?.positions};
    }catch(e){
      if(canStream&&!session&&/96 MiB|memory is full/.test(e.message))return openLong(file);
      throw e;
    }
  }
  async function openLong(file){
    const source=await diskRender({op:'decode'},file);
    try{
      const peaks=await index(source.blob);
      return {part:attach({...source,peaks}),name:file.name,tags:source.meta?.tags||{}};
    }catch(e){await source.dispose();throw e;}
  }
  function download(m,bytes){
    const ext=m.op==='save'?'wavecut':m.format==='wav24'?'wav':m.format;
    const stem=m.name.replace(/\.[^.]*$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,72)||'Audio';
    const a=document.createElement('a');
    a.download=stem+(m.op==='save'?'':'-edited')+'.'+ext;
    a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),bytes.size?1800000:60000);
    return a.download;
  }
  function storage(value){
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('wavecut-local:Audioeditor',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('sessions');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('sessions',value===undefined?'readonly':'readwrite');
        const store=tx.objectStore('sessions');
        const op=value===undefined?store.get('current'):value===null?store.delete('current'):store.put(value,'current');
        tx.oncomplete=()=>{db.close();resolve(op.result);};
        tx.onabort=()=>{db.close();reject(tx.error||Error('Could not access browser storage.'));};
      };
    });
  }
  async function pack(m){
    if(size(m.parts)*8>LongAudio.threshold)return {bytes:LongAudio.pack(m,audioBlob(m.parts))};
    return render({op:'pack',metadata:{tags:m.tags,positions:m.positions}},await join(m.parts));
  }
  async function local(action){
    if(action==='localOpen'){
      if(timeline[pointer]!==saved&&!await confirmDiscard())return;
      const file=await storage();
      require(file,'There is no saved session in this browser.');
      const doc=await work('Opening browser copy…',()=>open(new File([file],'Browser copy.wavecut')));
      if(doc)load(doc);
    }else if(action==='localSave'){
      if(await storage()&&!confirm('Replace the saved browser copy?'))return;
      await work('Saving to this browser…',async()=>{
        const result=await pack({parts,tags,positions:[start,end,cursor]});
        const estimate=await navigator.storage?.estimate?.();
        if(estimate?.quota)require((result.bytes.size??result.bytes.length)<=estimate.quota-estimate.usage,'There is not enough browser storage. Download a session instead.');
        await storage(result.bytes.buffer??result.bytes);
      });
      saved=timeline[pointer];syncDirty();notice('Saved in this browser. Clearing site data removes this copy.');
    }else if(confirm('Remove the saved browser copy?')){
      await storage(null);saved=null;syncDirty();notice('Browser copy removed.');
    }
  }
  async function handle(m,file){
    switch(m.op){
      case 'ready':return false;
      case 'state':dirty=m.data==='dirty';document.title=(dirty?'* ':'')+(m.name||'Wavecut')+' · Wavecut Web';return;
      case 'updateInfo':return {version:'Web 1.3.0 preview 6'};
      case 'release':
        const keep=new Set(m.keep);
        for(const [key,a] of clips)if(!keep.has(key)){if(a.blob)a.dispose?.();else used-=a.byteLength;clips.delete(key);}
        return;
      case 'open':return open(await choose());
      case 'drop':return open(file);
      case 'demo':{
        const res=await fetch('Practice.flac');
        require(res.ok,'Practice audio unavailable.');
        return open(new File([await res.blob()],'Practice.flac'));
      }
      case 'pcm':return new Float32Array((await join(m.parts)).buffer);
      case 'peaks':return peaks(m.parts,m.width);
      case 'effect':{
        const ticket=generation,mix=m.mix||[];
        const audio=await join([...m.parts,...mix]);current(ticket);
        const result=await render({op:'effect',effect:m.effect,args:m.args,split:size(m.parts)*8},audio);
        return register(result.bytes);
      }
      case 'save':return download(m,(await pack(m)).bytes);
      case 'export':return exportAudio(m);
      case 'recStart':require(!take,'Already recording.');take=LongAudio.recorder();return null;
      case 'recBlock':{
        require(take&&(m.batch?m.data instanceof ArrayBuffer&&m.data.byteLength<=1152000:m.data.length<=87384),'Invalid recording block.');
        const chunk=m.batch?new Uint8Array(m.data):Uint8Array.from(atob(m.data),x=>x.charCodeAt(0));
        await take.append(chunk);return null;
      }
      case 'recCancel':{const current=take;take=null;await current?.cancel();return null;}
      case 'recFinish':{
        require(take,'No audio captured.');
        const result=await take.finish();take=null;
        return result.blob?attach(result):register(result.bytes);
      }
      case 'cancel':generation++;active?.();return;
      default:throw Error('Unavailable in this browser build.');
    }
  }
  addEventListener('beforeunload',e=>{if(dirty||take||active){e.preventDefault();e.returnValue='';}});
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js',{scope:'./'}).catch(()=>notice('Offline cache unavailable.'));
  const transport={kind:'worker',subscribe(){},async send(m,file){
    const result=await handle(m,file);return {seq:m.seq,result};
  }};
  return {transport,local};
})();
