'use strict';
const {chromium,firefox,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const root=path.resolve('site');
const makeServer=()=>http.createServer((req,res)=>{
  const name=req.url==='/'?'index.html':req.url.slice(1);
  if(!/^[\w.-]+$/.test(name)||!fs.existsSync(path.join(root,name)))return res.writeHead(404).end();
  const mime={js:'application/javascript',wasm:'application/wasm',html:'text/html',css:'text/css',svg:'image/svg+xml',flac:'audio/flac'};
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type',mime[name.split('.').pop()]||'application/octet-stream');
  fs.createReadStream(path.join(root,name)).pipe(res);
});
async function verify(browserName){
  const server=makeServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  const full=browserName==='chromium',errors=[];
  const engine={chromium,firefox,webkit,msedge:chromium}[browserName];
  let watchdog;
  const browser=await engine.launch({headless:true,channel:browserName==='msedge'?'msedge':undefined,
    args:full?['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']:[]});
  try{
    const context=await browser.newContext({acceptDownloads:true,viewport:{width:1280,height:800}});
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    watchdog=setTimeout(()=>{console.error('TIMEOUT',browserName);browser.close();},135000);
    watchdog.unref();
    console.log('BEGIN',browserName,browser.version());
    page.on('console',m=>{if(m.type()==='error'||m.text().startsWith('encoded'))console.log(browserName,'console',m.text().slice(0,220));});
    page.on('pageerror',e=>{console.log(browserName,'page error',e.message);errors.push(e.message);});
    page.on('dialog',d=>d.accept());
    page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:'+port+'/')&&!r.url().startsWith('blob:'))errors.push('External request');});
    await page.goto('http://127.0.0.1:'+port+'/');
    await page.waitForFunction(()=>typeof platform!=='undefined'&&typeof act==='function');
    await page.evaluate(async()=>{
      await act('demo');
      if(lengthFrames<480000)throw Error('Practice audio failed');
      for(const a of ['classic','modern']){
        await act(a);
        if(classicView()!==(a==='classic'))throw Error('Theme');
        await drawWave();
      }
    });
    await require('./vocal.test.cjs')(context,page.url(),browserName);
    if(full)errors.push(...await require('./parity.cjs')(page));
    await page.evaluate(async()=>{
      start=cursor=120000;end=216000;
      await act('cut');await act('paste');
      await act('trim');await act('undo');await act('redo');
      if(lengthFrames!==96000)throw Error('Timeline');
      tags={title:'សាកល្បង'};start=10;end=80;cursor=0;
      await act('localSave');await act('new');await act('localOpen');
      if(tags.title!=='សាកល្បង'||cursor!==0||lengthFrames!==96000)throw Error('IndexedDB session');
      const original=await rpc('pcm',{parts});
      await rpc('recStart');
      await rpc('recBlock',{data:base64(original.slice(0,8192).buffer)});
      const clip=await rpc('recFinish');
      if(!(await rpc('pcm',{parts:[clip]})).every((v,i)=>original[i]===v))throw Error('PCM capture');
      collect();
      const waiting=rpc('effect',{parts,effect:'reverse',args:[]});
      native.postMessage({op:'cancel'});
      try{await waiting;throw Error('Expected cancellation');}catch(e){if(e.message!=='Cancelled')throw e;}
      if(!(await rpc('pcm',{parts})).every((v,i)=>original[i]===v))throw Error('Cancellation damaged source');
    });
    console.log('PASS',browserName,'speech, themes, clipboard, history, IndexedDB, capture and cancel');
    const cases=await page.evaluate(()=>Object.keys(effects));
    for(const key of full?cases:['reverse','speed','rnnoise','compressor']){
      try{
        const result=await page.evaluate(async key=>{
          let args=effects[key].slice(3).map(p=>Array.isArray(p[1])?p[2]||0:p[4]);
          if(key==='eq10'||key==='eq20')args=Array(Number(key.slice(2))).fill(2);
          if(key==='parametric')args=[120,3,0.8,1000,-5,1.5,6500,4,1];
          const req={parts:key==='silence'?[]:parts,effect:key,args};
          if(key==='mix')req.mix=parts;
          const p=await rpc('effect',req);
          const pcm=await rpc('pcm',{parts:[p]});
          if(!pcm.length||!pcm.every(Number.isFinite))throw Error('Invalid PCM');
          if(key==='reverse'){
            const orig=await rpc('pcm',{parts});
            if(!pcm.every((v,i)=>orig[orig.length-2-(i&~1)+(i%2)]===v))throw Error('Reverse samples');
          }
          if(key==='rnnoise'&&p.length!==lengthFrames)throw Error('Voice timing');
          if(key==='mute'&&pcm.some(x=>x!==0))throw Error('Mute');
          collect();
          return p.length;
        },key);
        console.log('PASS',browserName,'effect',key,result);
      }catch(e){console.log('FAIL',browserName,key,e.message.slice(0,270));errors.push(key);}
    }
    // Test every encoder independently of the browser's multi-download policy.
    for(const format of full?['opus','wav','wav24','mp3','flac','m4a','ogg']:['opus']){
      try {
        console.log('BEGIN codec',browserName,format);
        const frames=await page.evaluate(async format=>{
          const execute=(message,bytes)=>new Promise((resolve,reject)=>{
            const w=new Worker('worker.js');
            const t=setTimeout(()=>{w.terminate();reject(Error('Worker timeout'));},20000);
            w.onmessage=({data})=>{clearTimeout(t);w.terminate();if(data.error)reject(Error(data.error));else resolve(data);};
            w.onerror=e=>{clearTimeout(t);w.terminate();reject(Error(e.message));};
            w.postMessage({message,bytes},[bytes.buffer]);
          });
          const source=await rpc('pcm',{parts});
          const {bytes}=await execute({op:'export',format,rate:48000,channels:2,bitrate:128,tags},new Uint8Array(source.buffer));
          console.log('encoded',format,bytes.byteLength);
          const {bytes:decoded,meta}=await execute({op:'decode'},bytes);
          if(format==='opus'&&meta.tags.title!==tags.title)throw Error('Opus tag mismatch');
          const out=new Float32Array(decoded.buffer);
          if(!out.every(Number.isFinite)||!out.some(x=>Math.abs(x)>.01))throw Error('Invalid decoded audio');
          return out.length/2;
        },format);
        assert.ok(Math.abs(frames-96000)<=(['opus','m4a'].includes(format)?0:4800),'Decoded '+frames+' frames');
        console.log('PASS codec',browserName,format,frames);
      }catch(e){console.log('FAIL codec',format,e.message);errors.push(format);}
    }
    for(const fmt of ['wav','save']){
      try {
        const wait=page.waitForEvent('download',{timeout:12000}).catch(()=>null);
        await page.evaluate(fmt=>rpc(fmt==='save'?'save':'export',{parts,positions:[start,end,cursor],tags,name:'Test.wav',format:fmt,channels:2,rate:48000,bitrate:128}),fmt);
        const download=await wait;
        assert.ok(download);
        const file=await download.path();
        assert.ok(fs.statSync(file).size>128);
        const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator('header [data-act=open]').click()]);
        await picker.setFiles({name:download.suggestedFilename(),mimeType:'application/octet-stream',buffer:fs.readFileSync(file)});
        await page.waitForFunction(()=>!busy,{},{timeout:15000});
        const reopened=await page.evaluate(()=>[docName,lengthFrames,tags.title]);
        assert.equal(reopened[0],download.suggestedFilename());
        assert.ok(Math.abs(reopened[1]-96000)<=4800);
        if(fmt==='save')assert.equal(reopened[2],'សាកល្បង');
        await page.evaluate(async()=>{load(null);await act('localOpen');});
        console.log('PASS',browserName,'roundtrip',fmt);
      }catch(e){console.log('FAIL',browserName,fmt,e.message.slice(0,270));errors.push(fmt);
        await page.evaluate(async()=>{if($('#modal').open)$('#modal').close();load(null);await act('localOpen');});}
    }
    await page.locator('[data-menu="Tools"]').click();
    await page.locator('#popup [data-act="audioCheck"]').click();
    assert.ok(await page.locator('#checkStop').isHidden());
    if(full){
      await page.evaluate(()=>{
        window.checkTracks=[];
        const g=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia=async opts=>{
          const stream=await g(opts);window.checkTracks.push(...stream.getTracks());return stream;
        };
      });
      for(const side of ['Left','Right']){
        await page.locator('#check'+side).click();
        await page.waitForFunction(side=>document.querySelector('#checkStatus').innerText.includes('hear the '+side.toLowerCase()),side);
      }
      await page.locator('#checkMic').click();
      await page.waitForFunction(()=>document.querySelector('#checkStatus').dataset.result);
      assert.ok(await page.evaluate(()=>checkTracks.length===1 && checkTracks.every(t=>t.readyState==='ended') && !recording));
      await page.locator('#checkMic').click();
      await page.waitForFunction(()=>checkTracks.length===2);
      await page.locator('#checkStop').click();
      await page.waitForFunction(()=>checkTracks.every(t=>t.readyState==='ended'));
      await page.locator('#checkMic').click();
      await page.waitForFunction(()=>checkTracks.length===3);
    }
    await page.locator('#modal [data-close]').first().click();
    if(full)await page.waitForFunction(()=>checkTracks.every(t=>t.readyState==='ended'));
    assert.ok(await page.evaluate(()=>!recording && lengthFrames===96000 && tags.title==='សាកល្បង'));
    console.log('PASS',browserName,'audio check',full?'stereo, input, retry, stop and close':'opens without mic');
    if(full){
      await page.locator('#transport [data-act=record]').click();
      await page.waitForFunction(()=>!!recording&&recording.frames>=8192,null,{timeout:12000});
      await page.evaluate(async()=>{await act('finish');if(recording||timeline[pointer].label!=='Record')throw Error('Worklet stop');await act('undo');});
      console.log('PASS chromium simulated microphone through actual AudioWorklet');
    }
    if(full){
      const take=await context.newPage();
      take.setDefaultTimeout(15000);
      take.on('pageerror',e=>errors.push(e.message));
      await take.goto(page.url());
      const begin=()=>take.locator('#transport [data-act=record]').click();
      await begin();
      await take.waitForFunction(()=>recording?.frames>=24000 && document.querySelector('#takePlot'));
      const check=async()=>{
        const c=$('#takePlot'),g=c.getContext('2d'),d=g.getImageData(0,0,c.width,c.height).data;
        let head=0,ink=0;
        for(let i=0;i<d.length;i+=4){
          if(d[i]>220&&d[i+1]<145)head=Math.max(head,(i/4)%c.width);
          if(d[i+2]>200&&d[i+1]>145&&d[i]<175)ink++;
        }
        return {head,ink,frames:recording.frames,ms:$('#ms').textContent,undo:pointer};
      };
      const a=await take.evaluate(check);
      await take.waitForFunction(n=>recording.frames>=n+18000,a.frames);
      const b=await take.evaluate(check);
      assert.ok(a.head>0&&b.head>a.head&&b.ink>0&&a.ms!==b.ms&&a.undo===b.undo,JSON.stringify({a,b}));
      await take.screenshot({path:'recording.png'});
      await take.locator('#recbar [data-act=cancelRec]').click();
      await take.waitForFunction(()=>!recording&&!busy&&!$('#takePlot')&&!lengthFrames&&!$('#empty').hidden);
      await begin();
      await take.waitForFunction(()=>recording?.frames>=16384);
      await take.locator('#recbar [data-act=finish]').click();
      await take.waitForFunction(()=>!recording&&!busy&&!$('#takePlot')&&lengthFrames>=16384);
      await take.locator('#mtSwitch').click();
      const startTrack=()=>take.locator('#mt .mtBar [data-m=record]').click();
      await startTrack();
      await take.waitForFunction(()=>recording?.frames>=24000&&$('.mtTake canvas')?.clientWidth>0);
      const first=await take.locator('#mtNeedle').boundingBox();
      await take.waitForFunction(x=>$('#mtNeedle').getBoundingClientRect().x>x+6,first.x);
      assert.equal(await take.locator('#mtRows .mtClip').count(),1);
      await take.screenshot({path:'recording-mix.png'});
      await take.locator('.mtTake [data-m=discard]').click();
      await take.waitForFunction(()=>!recording&&!busy&&!$('.mtTake')&&!$('#mtRows').inert);
      assert.equal(await take.locator('#mtRows .mtClip').count(),1);
      await startTrack();
      await take.waitForFunction(()=>recording?.frames>=16384);
      await take.locator('.mtTake [data-m=stop]').click();
      await take.waitForFunction(()=>!recording&&!busy&&!$('.mtTake')&&$$('#mtRows .mtClip').length===2);
      await take.locator('#mt [data-m=undo]').click();
      assert.equal(await take.locator('#mtRows .mtClip').count(),1);
      await take.close({runBeforeUnload:false});
      console.log('PASS live waveform, advancing playhead, elapsed time, discard, stop and undo in both editors');
    }
    await page.setViewportSize({width:960,height:680});
    await page.evaluate(async()=>{
      for(const a of ['modern','classic']){
        await act(a);
        if(!$('#plot').width||!$('#plot').height||document.documentElement.scrollWidth>innerWidth+2)throw Error('Small window '+a);
      }
    });
    await page.waitForFunction(()=>navigator.serviceWorker?.controller,null,{timeout:15000});
    console.log('PASS',browserName,'service worker ready');
    // Close the actual HTTP listener. This also tests worker startup without
    // relying on per-engine emulated network settings.
    server.close();
    server.closeAllConnections();
    assert.equal(server.listening,false);
    await page.reload({waitUntil:'load',timeout:15000});
    await page.evaluate(async()=>{
      await act('localOpen');
      if(lengthFrames!==96000)throw Error('Offline session');
      const p=await rpc('effect',{parts,effect:'reverse',args:[]});
      if(p.length!==96000)throw Error('Offline engine');
    });
    console.log('PASS',browserName,'offline reload and edit at 960x680');
    await require('./multitrack.test.cjs')(page,browserName);
    assert.deepEqual(errors,[]);
    clearTimeout(watchdog);console.log('PASS browser',browserName,browser.version());
  }finally{
    clearTimeout(watchdog);
    if(server.listening){server.close();server.closeAllConnections();}
    await browser.close();
  }
}
Promise.allSettled(process.argv.slice(2).map(verify)).then(results=>{
  for(const r of results)if(r.status==='rejected'){console.error(r.reason);process.exitCode=1;}
});
