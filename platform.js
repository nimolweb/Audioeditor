'use strict';
// Host-neutral request/reply protocol. Host-side authorization remains mandatory.
const WavecutPlatform=(()=>{
  const requests=new Set('ready updateInfo updateBrowse updateCheck updateSave openTracks dropTracks pcm peaks recStart recBlock recCancel recFinish url demo open startup drop export save effect'.split(' '));
  const notices=new Set(['state','release','cancel','updateCancel']);
  const testRequests=new Set(['shot','compact']);
  const testNotices=new Set(['done']);
  const MAX_SEQ=2147483647;
  function webview(host){
    if(!host||typeof host.postMessage!=='function'||typeof host.addEventListener!=='function')return null;
    return {
      kind:'webview2',
      subscribe(receive){host.addEventListener('message',event=>receive(event.data));},
      send(message,file){
        if(file!==undefined&&file!==null){
          if(typeof host.postMessageWithAdditionalObjects!=='function')throw new Error('File drop is unavailable in this host.');
          host.postMessageWithAdditionalObjects(message,[file]);
        }else host.postMessage(message);
      }
    };
  }
  // Explicitly supplied worker; no URL or network access is created by this adapter.
  function worker(host){
    return {
      kind:'worker',
      subscribe(receive,fail){
        host.addEventListener('message',event=>receive(event.data));
        host.addEventListener('error',()=>fail(new Error('Audio worker failed.')));
        host.addEventListener('messageerror',()=>fail(new Error('Audio worker message could not be decoded.')));
      },
      send(message,file){host.postMessage({message,file});}
    };
  }
  // Future Tauri bootstrap injects the official invoke function and progress subscription.
  // Only one fixed command is invoked; native code must validate all payloads and grants.
  function tauri(invoke,subscribeProgress=()=>{}){
    return {
      kind:'tauri',
      subscribe(receive){subscribeProgress(receive);},
      send(message,file){
        if(file!==undefined&&file!==null)throw new Error('Native file drop requires a host-issued grant.');
        return invoke('wavecut_request',{message});
      }
    };
  }
  function unavailable(){
    return {
      kind:'unavailable',
      subscribe(){},
      send(message){
        // No document exists in this host; lifecycle notices have nothing to update.
        if(message.op==='state'||message.op==='release')return;
        throw new Error('Wavecut audio host is not available in this build.');
      }
    };
  }
  function create(transport,onNoticeError=error=>console.error(error)){
    const pending=new Map();
    let serial=0,failed=null;
    const legacy=transport.kind==='webview2';
    function reject(seq,error){
      const entry=pending.get(seq);
      if(!entry)return;
      pending.delete(seq);
      entry.reject(error instanceof Error?error:new Error(String(error)));
    }
    function receive(data){
      if(!data||!Number.isInteger(data.seq))return;
      const entry=pending.get(data.seq);
      if(!entry)return;
      if(data.percent!==undefined){
        const percent=data.percent;
        if(Number.isFinite(percent)&&percent>=entry.percent&&percent<=100){
          entry.percent=percent;
          if(entry.progress)entry.progress(percent);
        }
        return;
      }
      if(!Object.prototype.hasOwnProperty.call(data,'result')&&!Object.prototype.hasOwnProperty.call(data,'error'))return;
      if(data.error){reject(data.seq,new Error(String(data.error)));return;}
      pending.delete(data.seq);entry.resolve(data.result);
    }
    transport.subscribe(receive,error=>{
      failed=error instanceof Error?error:new Error(String(error));
      for(const seq of pending.keys())reject(seq,failed);
    });
    function payload(op,data,seq){
      if(!data||typeof data!=='object'||Array.isArray(data)||
        Object.prototype.hasOwnProperty.call(data,'op')||Object.prototype.hasOwnProperty.call(data,'seq'))
        throw new Error('Invalid platform request payload.');
      return seq===undefined?{...data,op}:{...data,op,seq};
    }
    function request(op,data={},file,progress){
      return new Promise((resolve,rejectRequest)=>{
        if(failed)throw failed;
        if(!requests.has(op)&&!(legacy&&testRequests.has(op)))throw new Error('Unsupported platform request: '+op);
        if(file!==undefined&&file!==null&&op!=='drop')throw new Error('Files are accepted only for drop.');
        if(serial>=MAX_SEQ)throw new Error('Platform request limit reached; reopen Wavecut.');
        const seq=++serial,message=payload(op,data,seq);
        pending.set(seq,{resolve,reject:rejectRequest,progress,percent:0});
        try{
          const response=transport.send(message,file);
          if(response&&typeof response.then==='function')response.then(reply=>{
            if(!reply||reply.seq!==seq||
              (!Object.prototype.hasOwnProperty.call(reply,'result')&&!Object.prototype.hasOwnProperty.call(reply,'error'))||
              reply.percent!==undefined)reject(seq,new Error('Invalid host reply.'));
            else receive(reply);
          },error=>reject(seq,error));
        }catch(error){reject(seq,error);}
      });
    }
    function notify(op,data={}){
      if(!notices.has(op)&&!(legacy&&testNotices.has(op)))throw new Error('Unsupported platform notice: '+op);
      const message=payload(op,data);
      try{
        if(failed)throw failed;
        const response=transport.send(message);
        if(response&&typeof response.then==='function')response.catch(onNoticeError);
      }catch(error){onNoticeError(error);}
    }
    return Object.freeze({request,notify,kind:transport.kind});
  }
  return Object.freeze({create,webview,worker,tauri,unavailable});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=WavecutPlatform;
