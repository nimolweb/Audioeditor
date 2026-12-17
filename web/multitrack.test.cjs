'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async function verifyMix(page,engine){
  const button=id=>page.locator('#mt [data-m="'+id+'"]').first();
  const lanes=page.locator('.mtRow'),cells=page.locator('.mtClip');
  const waitClosed=()=>page.waitForFunction(()=>!busy&&!$('#modal').open&&!LiveEffects.active);
  const drag=async(x,y,X,Y)=>{
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(X,Y,{steps:7});await page.mouse.up();
  };
  const live=async(multi)=>{
    const revision=()=>page.locator('.liveControls').evaluate(e=>+e.dataset.revision);
    const changed=async old=>{
      await page.waitForFunction(n=>$('.liveControls').dataset.playing==='true' && +$('.liveControls').dataset.revision>n && $('#liveTime').textContent,old)
        .catch(async e=>{console.error(engine,'loop',await page.evaluate(()=>[ctx?.state,ctx?.currentTime,$('#liveState')?.textContent,$('#dialogError')?.textContent]));throw e;});
    };
    await page.locator('#preview').click();await changed(0);
    let n=await revision();
    await page.locator('#modal .param input[type=range]').last().evaluate(el=>{
      for(const value of [13,29,37]){
        el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
      }
    });
    await changed(n);
    assert.equal(await page.locator('#modal .arg').last().inputValue(),'37');
    if(!multi&&engine==='chromium')await page.screenshot({path:'live.png'});
    for(const state of ['true','false']){
      n=await revision();await page.locator('#bypass').click();await changed(n);
      assert.equal(await page.locator('#bypass').getAttribute('aria-pressed'),state);
    }
    await page.locator(multi?'#apply':'#modal .buttons [data-close]').click();
    await waitClosed();
    console.log('PASS',engine,multi?'multitrack selection':'single track','loop, slider input, bypass and',multi?'apply':'cancel');
  };
  await page.setViewportSize({width:1280,height:900});
  const wave=await page.locator('#wave').boundingBox();
  await page.mouse.move(wave.x+wave.width*.45,wave.y+wave.height*.6);
  await page.locator('#pointerTime').waitFor();
  const before=await page.evaluate(async()=>{start=12000;end=84000;refresh();const i=pointer;await act('fx-reverb');return i;});
  await live(false);
  assert.equal(await page.evaluate(()=>pointer),before);
  await page.locator('#mtSwitch').click();
  assert.equal(await lanes.count(),1);
  await button('from').click();await button('from').click();assert.equal(await lanes.count(),3);
  await page.waitForFunction(()=>document.querySelectorAll('.mtClip canvas[data-key]').length===3);
  await page.locator('#mtScroll').evaluate(e=>{e.scrollTop=0;});
  await page.waitForFunction(()=>$('#mtFreq').width>300 && $('#mtHeat').width>300);
  const checkCharts=async()=>{
    await page.waitForFunction(()=>{
      const selector=$('#mtListen').getBoundingClientRect();
      const f=$('#mtFreq').getBoundingClientRect(),s=$('#mtHeat').getBoundingClientRect();
      const visible=(el,r)=>document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
      return selector.right<=f.left && f.right<s.left && f.width>150 && s.width>150 &&
        f.height>35 && s.height>35 && visible($('#mtListen'),selector) && visible($('#mtFreq'),f) && visible($('#mtHeat'),s);
    });
    await page.waitForFunction(()=>['#mtFreq','#mtHeat'].every(id=>{
      const c=$(id),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      for(let i=0;i<data.length;i+=4)if(data[i]>32||data[i+2]>32)return true;
      return false;
    }));
  };
  await checkCharts();
  await button('analysis').click();await page.locator('#mtAnalysis').waitFor({state:'hidden'});
  await button('analysis').click();
  await page.locator('#mtListen').selectOption('track');
  const divider=page.locator('.analysisResize');
  await divider.press('ArrowDown');assert.equal(await divider.getAttribute('aria-valuenow'),'138');
  await divider.press('ArrowUp');
  // Wait for the layout observer to replace rows after a panel resize.
  const box=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const {x,y}=document.querySelector('.mtResize').getBoundingClientRect();resolve({x,y});
  }))));
  await page.mouse.move(box.x+85,box.y+4);
  await page.mouse.down();await page.mouse.move(box.x+85,box.y-44,{steps:5});await page.mouse.up();
  // WebKit can dispatch the final pointerup after the mouse promise resolves.
  // Measure the current rows on the same frame, never detached handles.
  const heights=async()=>{
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('.mtRow'),r=>r.offsetHeight).join(',')==='128,176,176')
      .catch(async e=>{console.error(engine,'resize',await page.evaluate(()=>Array.from(document.querySelectorAll('.mtRow'),r=>[r.style.height,r.offsetHeight])));throw e;});
    return page.evaluate(()=>Array.from(document.querySelectorAll('.mtRow'),r=>r.offsetHeight));
  };
  assert.deepEqual(await heights(),[128,176,176]);
  const middle=lanes.nth(1);
  await middle.locator('input[data-field=name]').fill('សំឡេង');await middle.locator('input[data-field=name]').press('Tab');
  await middle.locator('[data-m=solo]').click();
  await middle.locator('input[data-field=pan]').press('ArrowRight');
  await lanes.nth(2).locator('[data-m=mute]').click();
  const first=lanes.first(),region=page.locator('.mtSelection');
  const intact=()=>lanes.nth(1).locator('.mtClip').evaluate(el=>[el.style.left,el.style.width]);
  const other=await intact();
  const select=async()=>{
    const r=await cells.first().boundingBox();
    await drag(r.x+.18*r.width,r.y+55,r.x+.62*r.width,r.y+55);
    await region.waitFor();assert.match(await page.locator('#mtTip').innerText(),/Start .*End .*Length/);
    assert.deepEqual(await intact(),other);
    return r;
  };
  const box1=await select();
  const edge=await region.locator('[data-edge=b]').boundingBox();
  await drag(edge.x+5,edge.y+43,edge.x+68,edge.y+43);
  await page.waitForFunction(w=>$('.mtSelection').offsetWidth>w,box1.width*.47);
  assert.equal(await cells.count(),3);
  assert.equal(await cells.first().evaluate(e=>e.style.left),'0px');
  await page.mouse.move(box1.x+box1.width*.4,box1.y+70);
  await page.locator('#pointerTime').waitFor();
  assert.match(await page.locator('#pointerTime').innerText(),/00:00\.\d{3}.*–/);
  if(engine==='chromium')await page.screenshot({path:'range.png'});
  await page.keyboard.press('Control+x');
  await page.waitForFunction(()=>$$('.mtClip').length===4);
  assert.deepEqual(await intact(),other);
  await button('paste').click();await page.waitForFunction(()=>$$('.mtClip').length===5);
  await button('undo').click();await button('undo').click();
  assert.equal(await cells.count(),3);
  await page.mouse.dblclick(box1.x+box1.width*.4,box1.y+60);
  await page.waitForFunction(w=>$('.mtSelection')?.offsetWidth>=w-2,box1.width);
  await button('home').click();
  if(engine==='chromium'){
    for(const op of ['delete','trim','silence']){
      await select();await button(op).click();
      await page.waitForFunction(n=>!busy&&$$('.mtClip').length===n,op==='silence'?5:op==='trim'?3:4);
      assert.deepEqual(await intact(),other);await button('undo').click();
    }
  }
  await select();await first.locator('[data-m=fx]').click();
  await page.locator('#mtEffect').selectOption('reverb');await live(true);
  assert.equal(await cells.count(),5);
  // Reverb appends a tail. Fit changes the pixel scale of every track.
  // Convert the untouched track's width back to seconds before checking it.
  const [left,width]=await intact();
  assert.equal(left,other[0]);
  const span=await page.locator('#mtDur').evaluate(e=>parseFloat(e.textContent.split(':')[1]));
  assert.ok(span>2 && Math.abs(parseFloat(width)*span/parseFloat(other[1])-2)<.002);
  await button('undo').click();
  assert.deepEqual(await intact(),other);
  await page.locator('#mtListen').selectOption('mix');
  console.log('PASS',engine,'frequency, spectrogram, source, resize, pointer times, waveform range, handle, cut, paste, undo and double click');
  let rect=await cells.first().boundingBox();
  await page.mouse.click(rect.x+rect.width/2,rect.y+30);await button('split').click();
  assert.equal(await cells.count(),4);
  rect=await cells.nth(1).boundingBox();
  await page.mouse.move(rect.x+24,rect.y+11);await page.mouse.down();
  await page.mouse.move(rect.x+80,rect.y+11,{steps:5});await page.mouse.up();
  await page.waitForFunction(w=>parseFloat(document.querySelectorAll('.mtClip')[1].style.left)>w,rect.width+5);
  await button('undo').click();await button('redo').click();
  await button('theme').click();await checkCharts();await button('theme').click();await checkCharts();
  await middle.locator('[data-m=fx]').click();
  await page.locator('#mtEffect').selectOption('reverse');await page.locator('#apply').click();
  await page.waitForFunction(()=>!busy&&!document.querySelector('#modal').open);
  await page.waitForFunction(()=>document.querySelectorAll('.mtClip canvas[data-key]').length>=3);
  if(engine==='chromium'){
    await page.setViewportSize({width:1240,height:860});
    await page.waitForFunction(()=>document.querySelectorAll('.mtClip canvas[data-key]').length===4);
    await page.screenshot({path:'multitrack.png'});
    await button('play').click();
    await page.waitForFunction(()=>document.querySelector('[data-m=play]').dataset.on==='true');
    await button('stop').click();
    for(const id of ['save','export']){
      const event=page.waitForEvent('download');
      await button(id).click();
      if(id==='export')await page.locator('#apply').click();
      const file=await event,raw=fs.readFileSync(await file.path());
      await page.waitForFunction(()=>!busy&&!document.querySelector('#modal').open);
      if(id==='save'){
        assert.equal(raw.toString('ascii',0,4),'WCV1');
        const meta=JSON.parse(raw.toString('utf8',8,8+raw.readUInt32LE(4)));
        assert.equal(meta.tags['wavecut.multitrack'],'1');
        const project=JSON.parse(meta.tags['lanes.0'])[1];
        assert.equal(project[1][0],'សំឡេង');assert.equal(project[1][3],1);
        assert.equal(project[1][5],true);assert.equal(project[2][4],true);
        await button('clear').click();assert.equal(await lanes.count(),0);
        const dialog=page.waitForEvent('filechooser');await button('open').click();
        await (await dialog).setFiles({name:'Test.wavecut',mimeType:'application/octet-stream',buffer:raw});
        await page.waitForFunction(()=>document.querySelectorAll('.mtRow').length===3);
        assert.deepEqual(await heights(),[128,176,176]);assert.equal(await cells.count(),4);
      }else{
        assert.equal(raw.toString('ascii',0,4),'RIFF');assert.ok(raw.length>384000);
      }
    }
    const dialog=page.waitForEvent('filechooser');await button('open').click();
    const practice=fs.readFileSync('site/Practice.flac');
    await (await dialog).setFiles(['A','B'].map(name=>({name:name+'.flac',mimeType:'audio/flac',buffer:practice})));
    await page.waitForFunction(()=>document.querySelectorAll('.mtRow').length===5);
    console.log('PASS multitrack multi-file picker, WCV1 save, reopen, mix export and playback controls');
  }
  await button('leave').click();
  assert.ok(await page.evaluate(()=>!Multi.active&&lengthFrames===96000));
  console.log('PASS multitrack',engine,'heights, solo, mute, pan, rename, split, move, undo, redo, track effect, both themes and single-track preservation');
};
