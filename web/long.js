'use strict';
// Browser scratch files belong to one live tab. A released Web Lock makes
// abandoned files eligible for removal on the next visit.
const LongAudio=(()=>{
  const MiB=1024**2,threshold=16*MiB,limit=12*1024*MiB,bin=1024;
  const check=(ok,why='Damaged audio or project.')=>{if(!ok)throw Error(why);};
  const prefix='wavecut-audioeditor-',scope=prefix+crypto.randomUUID();
  let workspace;
  async function directory(){
    check(navigator.storage?.getDirectory&&navigator.locks,'Use a current desktop browser with local storage enabled for long audio.');
    const root=await navigator.storage.getDirectory();
    for await(const [n,h] of root){
      if(h.kind==='directory'&&n.startsWith(prefix)&&n!==scope&&/^[0-9a-f-]{36}$/.test(n.slice(prefix.length))){
        // Never delete another open tab's working directory.
        navigator.locks.request(n,{ifAvailable:true},lock=>lock?root.removeEntry(n,{recursive:true}):undefined).catch(()=>{});
      }
    }
    return new Promise((resolve,reject)=>{
      navigator.locks.request(scope,async()=>{
        resolve(await root.getDirectoryHandle(scope,{create:true}));
        await new Promise(()=>{});
      }).catch(reject);
    });
  }
  async function temp(){
    const root=await(workspace??=directory()),name=crypto.randomUUID();
    const handle=await root.getFileHandle(name,{create:true});
    const dispose=()=>root.removeEntry(name).catch(()=>{});
    return {handle,dispose};
  }
  function index(){
    // Hold only min/max values for each 1024-frame bin. Fine zoom uses raw PCM.
    let frames=0;
    const blocks=[];
    function push(a){
      for(let i=0;i<a.length;){
        const cell=Math.floor(frames/bin),k=(cell%4096)*4;
        const block=blocks[Math.floor(cell/4096)]??=new Float32Array(4096*4);
        const stop=Math.min(i+2*(bin-frames%bin),a.length);
        frames+=(stop-i)/2;
        let l=block[k],h=block[k+1],r=block[k+2],s=block[k+3];
        while(i<stop){
          const x=a[i++],y=a[i++];
          l=Math.min(l,x);h=Math.max(h,x);r=Math.min(r,y);s=Math.max(s,y);
        }
        check(Number.isFinite(l)&&Number.isFinite(h)&&Number.isFinite(r)&&Number.isFinite(s),'Invalid sample values.');
        block.set([l,h,r,s],k);
      }
    }
    function visit(from,length,write){
      for(let a=from;a<from+length;){
        const cell=Math.floor(a/bin),b=blocks[Math.floor(cell/4096)],k=cell%4096*4;
        write(a-from,b[k],b[k+1],b[k+2],b[k+3]);
        a=(cell+1)*bin;
      }
    }
    return {push,visit};
  }
  async function inspect(blob,cancel,progress){
    check(blob.size>0&&blob.size<=limit&&blob.size%8===0);
    const peaks=index();
    for(let at=0;at<blob.size;at+=4*MiB){
      check(!cancel(),'Cancelled');
      const bytes=await blob.slice(at,at+4*MiB).arrayBuffer();
      peaks.push(new Float32Array(bytes));progress(at/blob.size);
    }
    return peaks;
  }
  function recorder(){
    let n=0,pending=0,chunks=[],file,stream;
    const peaks=index();
    async function flush(){
      if(!pending)return;
      await stream.write(new Blob(chunks));chunks=[];pending=0;
    }
    async function append(bytes){
      check(bytes.byteLength>0&&bytes.byteLength%8===0&&n+bytes.byteLength<=limit,'Invalid block or recording too long.');
      peaks.push(new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4));
      n+=bytes.byteLength;pending+=bytes.byteLength;chunks.push(bytes);
      if(n>=threshold&&!file&&navigator.storage?.getDirectory&&navigator.locks){
        file=await temp();
        if(file.handle.createWritable)stream=await file.handle.createWritable();
      }
      if(stream&&pending>=2*MiB)await flush();
      if(!stream)check(n<=96*MiB,'Long recordings need a current browser with writable local storage.');
    }
    async function finish(){
      check(n>0,'No audio captured.');
      if(!stream){await file?.dispose();return {bytes:new Uint8Array(await new Blob(chunks).arrayBuffer())};}
      await flush();await stream.close();stream=null;
      const blob=await file.handle.getFile();
      check(blob.size===n,'Incomplete recording. Check available storage.');
      return {blob,peaks,dispose:file.dispose};
    }
    async function cancel(){try{await stream?.abort();}finally{await file?.dispose();}}
    return {append,finish,cancel};
  }
  function validate(meta,bytes){
    const enc=new TextEncoder(),str=(s,n)=>typeof s==='string'&&!s.includes('\0')&&enc.encode(s).length<=n;
    check(bytes>0&&bytes<=limit&&bytes%8===0&&meta&&typeof meta==='object'&&!Array.isArray(meta));
    check(Object.keys(meta).every(k=>['name','part','tags','positions'].includes(k))&&meta.part==null&&(meta.name==null||str(meta.name,16384)));
    const {tags={},positions:p}=meta;
    check(tags&&typeof tags==='object'&&!Array.isArray(tags)&&Object.keys(tags).length<=64);
    for(const [k,v] of Object.entries(tags))check(k&&str(k,128)&&str(v,16384));
    if(p!=null)check(Array.isArray(p)&&p.length===3&&p.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=bytes/8)&&p[0]<=p[1]);
  }
  function pack(m,pcm){
    const meta={name:null,part:null,tags:m.tags,positions:m.positions};
    validate(meta,pcm.size);
    const data=new TextEncoder().encode(JSON.stringify(meta));
    check(data.length<=MiB,'Project metadata is too large.');
    const head=Uint8Array.of(87,67,86,49,0,0,0,0);
    new DataView(head.buffer).setUint32(4,data.length,true);
    return new Blob([head,data,pcm]);
  }
  async function unpack(file){
    const view=new DataView(await file.slice(0,8).arrayBuffer());
    check(view.byteLength===8&&view.getUint32(0)===0x57435631);
    const n=view.getUint32(4,true);check(n>=2&&n<=MiB&&file.size>8+n);
    const raw=await file.slice(8,8+n).arrayBuffer();
    const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
    const blob=file.slice(8+n);validate(meta,blob.size);
    return {blob,meta};
  }
  return {temp,recorder,inspect,pack,unpack,threshold,limit,bin};
})();
