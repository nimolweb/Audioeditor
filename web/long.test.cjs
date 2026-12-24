'use strict';
// Exercise the real browser storage pipeline with accelerated capture and a
// desktop profile. The only non-silent input is the bundled practice speech.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wavecut-browser-'));
(async()=>{
  const browser=await chromium.launchPersistentContext(dir,{headless:true,acceptDownloads:true,viewport:{width:1320,height:870}});
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>{console.log('Page error',e.message);errors.push(e.message);});
  page.on('console',m=>{if(m.text().startsWith('PASS'))console.log(m.text());});
  page.setDefaultTimeout(18000);
  try{
    await page.goto(process.argv[2]||'http://127.0.0.1:8754/');
    await page.waitForFunction(()=>typeof WaveExport!=='undefined'&&typeof act==='function');
    const details=await page.evaluate(async()=>{
      const doc=await rpc('demo'),sample=segment([doc.part],120000,120000+3*RATE);
      const voice=await rpc('pcm',{parts:sample}),gap=new Float32Array(voice.length);
      const frames=7200*RATE;
      await rpc('recStart');
      for(let i=0;i<2400;i++){
        const data=(i%100===0||i===2399)?voice:gap;
        await rpc('recBlock',{batch:true,data:data.buffer});
      }
      const part=await rpc('recFinish');
      if(part.length!==frames)throw Error('Recording length '+part.length);
      load({part,name:'Long recording.wav'});
      const display=await rpc('peaks',{parts,width:1300});
      if(!display.some(v=>Math.abs(v)>.01))throw Error('Empty waveform');
      const tail=await rpc('pcm',{parts:segment(parts,frames-3*RATE,frames)});
      if(!tail.every((v,i)=>v===voice[i]))throw Error('Last block differs');
      start=cursor=frames-2*RATE;end=frames-RATE;
      await act('cut');
      if(lengthFrames!==frames-RATE)throw Error('Cut');
      await act('undo');
      if(lengthFrames!==frames)throw Error('Undo');
      return {frames,quota:(await navigator.storage.estimate()).quota};
    });
    console.log('PASS two-hour recording, waveform, tail, cut, undo',details);
    await page.evaluate(()=>act('export'));
    await page.selectOption('#preset','speech');
    await page.fill('#targetMB','10');
    assert.ok(await page.isDisabled('#apply'));
    await page.fill('#targetMB','50');
    assert.ok(await page.isEnabled('#apply'));
    console.log('PASS upload target',await page.innerText('#estSize'),await page.innerText('#bitLabel'));
    await page.screenshot({path:'export.png'});
    await page.click('#preview');
    await page.waitForFunction(()=>running?.preview&&preview?.length>0);
    await page.click('#preview');
    await page.selectOption('#preset','archive');
    const wait=page.waitForEvent('download',{timeout:720000});
    await page.click('#apply');
    await page.waitForFunction(()=>!busy,null,{timeout:715000});
    if(await page.isVisible('#dialogError'))throw Error(await page.innerText('#dialogError'));
    const file=await wait,source=await file.path();
    assert.match(file.suggestedFilename(),/flac$/);
    console.log('PASS FLAC file size',fs.statSync(source).size);
    const input=await page.evaluateHandle(()=>{
      const picker=document.createElement('input');picker.type='file';document.body.append(picker);return picker;
    });
    await input.asElement().setInputFiles(source);
    const result=await page.evaluate(async el=>{
      const doc=await rpc('drop',{},el.files[0]),n=doc.part.length;
      const tail=await rpc('pcm',{parts:segment([doc.part],n-RATE,n)});
      if(!tail.some(x=>Math.abs(x)>.01))throw Error('Silent ending');
      collect();return n;
    },input);
    assert.equal(result,details.frames);
    console.log('PASS two-hour browser export and reimport',result);
    await page.evaluate(async()=>{
      const n=lengthFrames;start=0;end=300*RATE;await act('trim');
      if(n!==345600000||lengthFrames!==14400000)throw Error('Trim');
      Multi.enter();await Multi.action('export');
    });
    await page.selectOption('#preset','voice');
    await page.fill('#targetMB','2');
    await page.click('#preview');
    await page.waitForFunction(()=>running?.preview&&preview?.length>0);
    await page.click('#preview');
    const mix=page.waitForEvent('download',{timeout:120000});
    await page.click('#apply');
    await page.waitForFunction(()=>!busy,null,{timeout:119000});
    if(await page.isVisible('#dialogError'))throw Error(await page.innerText('#dialogError'));
    const item=await mix;
    assert.match(item.suggestedFilename(),/opus$/);
    const size=fs.statSync(await item.path()).size;
    assert.ok(size>0&&size<=2000000);
    console.log('PASS multitrack 5-minute Opus upload and encoded preview',size);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
