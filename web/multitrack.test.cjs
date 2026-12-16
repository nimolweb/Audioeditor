'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async function verifyMix(page,engine){
  const button=id=>page.locator('#mt [data-m="'+id+'"]').first();
  const lanes=page.locator('.mtRow'),cells=page.locator('.mtClip');
  await page.locator('#mtSwitch').click();
  assert.equal(await lanes.count(),1);
  await button('from').click();await button('from').click();assert.equal(await lanes.count(),3);
  await page.waitForFunction(()=>document.querySelectorAll('.mtClip canvas[data-key]').length===3);
  const grip=lanes.first().locator('.mtResize'),box=await grip.boundingBox();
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
  let rect=await cells.first().boundingBox();
  await page.mouse.click(rect.x+rect.width/2,rect.y+30);await button('split').click();
  assert.equal(await cells.count(),4);
  rect=await cells.nth(1).boundingBox();
  await page.mouse.move(rect.x+24,rect.y+11);await page.mouse.down();
  await page.mouse.move(rect.x+80,rect.y+11,{steps:5});await page.mouse.up();
  await page.waitForFunction(w=>parseFloat(document.querySelectorAll('.mtClip')[1].style.left)>w,rect.width+5);
  await button('undo').click();await button('redo').click();
  await button('theme').click();await button('theme').click();
  await middle.locator('[data-m=fx]').click();
  await page.locator('#mtEffect').selectOption('reverse');await page.locator('#apply').click();
  await page.waitForFunction(()=>!busy&&!document.querySelector('#modal').open);
  await page.waitForFunction(()=>document.querySelectorAll('.mtClip canvas[data-key]').length>=3);
  if(engine==='chromium'){
    await page.setViewportSize({width:1240,height:720});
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
