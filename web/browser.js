'use strict';
const WavecutWeb=(()=>{
  const clips=new Map(), MiB=1024**2, max=96*MiB, quota=192*MiB;
  let id=0, used=0, active, take=null, dirty=false;
  function require(ok,message){if(!ok)throw Error(message);}
  function limit(n){require(Number.isSafeInteger(n)&&n>=0&&n<=max,'Limit per edit is 96 MiB of stereo audio (4 min 22 s). Select a shorter region.');}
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
  function chunks(parts){
    require(Array.isArray(parts)&&parts.length<=65536,'Too many edits.');
    return parts.map(p=>{
      const a=clips.get(p.id);
      require(a&&Number.isSafeInteger(p.start)&&p.start>=0&&Number.isSafeInteger(p.length)&&p.length>0
        &&p.start+p.length<=a.length/2,'Selection is no longer available.');
      return a.subarray(p.start*2,(p.start+p.length)*2);
    });
  }
  function join(parts){
    const data=chunks(parts);
    const n=data.reduce((sum,a)=>sum+a.length,0);
    limit(n*4);
    const out=new Float32Array(n);
    let pos=0;
    for(const a of data){out.set(a,pos);pos+=a.length;}
    return new Uint8Array(out.buffer);
  }
  function peaks(parts,width){
    require(Number.isInteger(width)&&width>0&&width<=10000,'Invalid waveform width.');
    const data=chunks(parts), frames=data.reduce((n,b)=>n+b.length/2,0);
    const result=new Float32Array(4*width);
    let pos=0;
    for(const a of data)for(let i=0;i<a.length;i+=2){
      const k=Math.floor(pos++*width/frames)*4;
      result[k]=Math.min(result[k],a[i]);result[k+1]=Math.max(result[k+1],a[i]);
      result[k+2]=Math.min(result[k+2],a[i+1]);result[k+3]=Math.max(result[k+3],a[i+1]);
    }
    return result;
  }
  function render(message,bytes){
    require(!active,'Wait for the previous edit.');
    return new Promise((resolve,reject)=>{
      const w=new Worker('worker.js');
      const finish=(data,error)=>{
        w.terminate();clearTimeout(timer);active=null;
        if(error)reject(new Error(error));else resolve(data);
      };
      const timer=setTimeout(()=>finish(null,'Processing timed out.'),120000);
      active=()=>finish(null,'Cancelled');
      w.onerror=e=>{e.preventDefault();finish(null,e.message||'Unable to start the local audio engine.');};
      w.onmessage=({data})=>finish(data,data.error);
      w.postMessage({message,bytes},[bytes.buffer]);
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
  async function open(file){
    if(!file)return null;
    const session=/\.wavecut$/i.test(file.name);
    require(file.size>0 && file.size<=max+(session?1048584:0),'File is empty or larger than the browser limit.');
    const raw=new Uint8Array(await file.arrayBuffer());
    const {bytes,meta}=await render({op:'decode',session},raw);
    return {part:register(bytes),name:file.name,tags:meta?.tags||{},positions:meta?.positions};
  }
  function download(m,bytes){
    const ext=m.op==='save'?'wavecut':m.format==='wav24'?'wav':m.format;
    const stem=m.name.replace(/\.[^.]*$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,72)||'Audio';
    const a=document.createElement('a');
    a.download=stem+(m.op==='save'?'':'-edited')+'.'+ext;
    a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    return a.download;
  }
  function storage(value){
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('wavecut-local',1);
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
  const pack=m=>render({op:'pack',metadata:{tags:m.tags,positions:m.positions}},join(m.parts));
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
        if(estimate?.quota)require(result.bytes.length<=estimate.quota-estimate.usage,'There is not enough browser storage. Download a session instead.');
        await storage(result.bytes.buffer);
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
        for(const [key,a] of clips)if(!keep.has(key)){used-=a.byteLength;clips.delete(key);}
        return;
      case 'open':return open(await choose());
      case 'drop':return open(file);
      case 'demo':{
        const res=await fetch('Practice.flac');
        require(res.ok,'Practice audio unavailable.');
        return open(new File([await res.blob()],'Practice.flac'));
      }
      case 'pcm':return new Float32Array(join(m.parts).buffer);
      case 'peaks':return peaks(m.parts,m.width);
      case 'effect':{
        const mix=m.mix||[];
        const result=await render({op:'effect',effect:m.effect,args:m.args,split:size(m.parts)*8},join([...m.parts,...mix]));
        return register(result.bytes);
      }
      case 'save':return download(m,(await pack(m)).bytes);
      case 'export':{
        const {bytes}=await render({...m,parts:undefined},join(m.parts));
        if(m.preview)return register((await render({op:'decode'},bytes)).bytes);
        if(m.maxBytes)require(bytes.length<=m.maxBytes,'Export exceeds the target size.');
        return download(m,bytes);
      }
      case 'recStart':require(!take,'Already recording.');take={chunks:[],n:0};return null;
      case 'recBlock':{
        require(take&&(m.batch?m.data instanceof ArrayBuffer&&m.data.byteLength<=1152000:m.data.length<=87384),'Invalid recording block.');
        const chunk=m.batch?new Uint8Array(m.data):Uint8Array.from(atob(m.data),x=>x.charCodeAt(0));
        require(chunk.length%8===0,'Invalid recording block.');
        limit(take.n+chunk.length);
        require(used+take.n+chunk.length<=quota,'Not enough memory for this recording.');
        take.n+=chunk.length;take.chunks.push(chunk);return null;
      }
      case 'recCancel':take=null;return null;
      case 'recFinish':{
        require(take?.n,'No audio captured.');
        const bytes=new Uint8Array(take.n);
        let i=0;for(const a of take.chunks){bytes.set(a,i);i+=a.length;}
        take=null;return register(bytes);
      }
      case 'cancel':active?.();return;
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
