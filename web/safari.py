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
      return result;
    })().then(done,e=>done({error:e.message}));
    """
    rows=driver("POST",session+"/execute/async",{"script":test,"args":[]})
    assert len(rows)==4
    print("PASS Safari native editing, themes, voice, pitch, compressor and reverse",rows)
finally:
    if session:
        driver("DELETE",session)
    proc.terminate()
    server.shutdown()
