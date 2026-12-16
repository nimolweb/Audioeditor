"""Live Safari on an isolated macOS Actions runner, against loopback only."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
import json, subprocess, threading, time
from urllib.request import Request,urlopen
from urllib.error import HTTPError

def driver(method,path,data=None):
    raw=json.dumps(data).encode() if data is not None else None
    req=Request("http://127.0.0.1:4491"+path,raw,{"Content-Type":"application/json"},method=method)
    try:
        with urlopen(req,timeout=100) as response:
            val=json.load(response)["value"]
    except HTTPError as e:
        raise RuntimeError(e.read().decode()[:600]) from e
    if isinstance(val,dict) and "error" in val:
        raise RuntimeError(str(val)[:500])
    return val

server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory="site"))
threading.Thread(target=server.serve_forever,daemon=True).start()
proc=subprocess.Popen(["/usr/bin/safaridriver","-p","4491"])
session=None
try:
    for _ in range(30):
        try:
            driver("GET","/status")
            break
        except OSError:
            time.sleep(.5)
    result=driver("POST","/session",{"capabilities":{"alwaysMatch":{"browserName":"safari"}}})
    session="/session/"+result["sessionId"]
    print("Safari",result["capabilities"]["browserVersion"])
    driver("POST",session+"/timeouts",{"script":90000})
    driver("POST",session+"/url",{"url":f"http://127.0.0.1:{server.server_port}/"})
    test="""
    const done=arguments[arguments.length-1];
    (async()=>{
      await act('audioCheck');
      if(!document.querySelector('#checkMic')||!document.querySelector('#checkStop').hidden)throw Error('Audio check');
      const closed=new Promise(resolve=>document.querySelector('#modal').addEventListener('close',resolve,{once:true}));
      document.querySelector('#modal').close();await closed;
      await act('demo');
      const speech=segment(parts,120000,216000);
      const result=[];
      for(const [effect,args] of [['reverse',[]],['rnnoise',[100]],['pitch',[2]],['compressor',[-18,4,10,150,3]]]){
        let p=await rpc('effect',{parts:speech,effect,args});
        const data=await rpc('pcm',{parts:[p]});
        if(p.length!==96000||data.length!==192000||!data.every(Number.isFinite))throw Error(effect);
        result.push([effect,p.length]);
      }
      start=120000;end=216000;await act('trim');
      await act('modern');await act('classic');await act('undo');await act('redo');
      if(!classicView()||lengthFrames!==96000)throw Error('Editing');
      const run=(message,bytes)=>new Promise((resolve,reject)=>{
        const w=new Worker('worker.js');
        const fail=error=>{w.terminate();reject(Error(error));};
        w.onmessage=({data})=>{if(data.error)fail(data.error);else {w.terminate();resolve(data);}};
        w.onerror=e=>fail(e.message);
        w.postMessage({message,bytes},[bytes.buffer]);
      });
      const source=await rpc('pcm',{parts});
      const {bytes}=await run({op:'export',format:'opus',channels:1,rate:48000,bitrate:96,tags:{title:'សាកល្បង'}},new Uint8Array(source.buffer));
      const output=await run({op:'decode'},bytes);
      const decoded=new Float32Array(output.bytes.buffer);
      if(decoded.length!==192000||!decoded.every(Number.isFinite)||!decoded.some(x=>Math.abs(x)>.01)||
          output.meta.tags.title!=='សាកល្បង')throw Error('Opus reimport');
      result.push(['mono Opus',decoded.length/2]);
      Multi.enter();await Multi.action('from');await Multi.action('fold',0);
      if(document.querySelectorAll('.mtRow').length!==2||document.querySelector('.mtRow').offsetHeight!==68)throw Error('Multitrack');
      Multi.leave();if(lengthFrames!==96000)throw Error('Single-track session');
      return result;
    })().then(done,e=>done({error:e.message}));
    """
    rows=driver("POST",session+"/execute/async",{"script":test,"args":[]})
    assert len(rows)==5
    print("PASS Safari native editing, themes, voice, pitch, compressor and reverse",rows)
finally:
    if session:
        driver("DELETE",session)
    proc.terminate()
    server.shutdown()
