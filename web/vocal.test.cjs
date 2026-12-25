'use strict';
const assert=require('node:assert/strict');
module.exports=async function vocal(context,url,engine){
  const p=await context.newPage(),errors=[];
  p.setDefaultTimeout(10000);p.on('pageerror',e=>{errors.push(e.message);console.error('Vocal UI',e.message);});
  p.on('dialog',d=>d.accept());
  const click=q=>p.locator(q).first().click();
  const mt=id=>click('#mt [data-m="'+id+'"]');
  const applied=()=>p.waitForFunction(()=>!busy&&!$('#modal').open);
  const preview=async()=>{
    await click('#vsListen');
    await p.waitForFunction(()=>$('#vsPeak').textContent.includes('.')&&!$('#vsListen').disabled);
  };
  try{
    await p.goto(url);
    await click('[data-act=vocal]');
    assert.ok(await p.isDisabled('#vsApply'));
    assert.ok(await p.isVisible('#vsStart'));assert.ok(!await p.isChecked('#vsMonitor'));
    await click('#vsCancel');
    await p.evaluate(async()=>{
      await act('demo');await act('modern');start=cursor=120000;end=216000;refresh();
      window.dryTest={parts:JSON.stringify(parts),n:lengthFrames,pcm:floats(await rpc('pcm',{parts:segment(parts,start,end)}))};
    });
    await click('[data-act=vocal]');assert.equal(await p.locator('#vsList button').count(),20);
    assert.ok(await p.evaluate(()=>{
      const chart=$('#vsCanvas').getBoundingClientRect(),head=$('#vsSave').getBoundingClientRect();
      return chart.top>=head.bottom&&chart.width>250&&chart.width<650;
    }));
    await preview();
    assert.equal(await p.locator('#vmModel option').count(),8);
    assert.equal(await p.inputValue('#vmModel'),'');
    assert.equal(await p.getAttribute('#vmMix','aria-checked'),'true');
    const setSlider=(name,value)=>p.locator(name).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input'));},value);
    for(const id of ['sm7b','u47','c12','251','c414','u67','u87']){
      await p.selectOption('#vmModel',id);
      assert.equal(await p.getAttribute('#vmOn','aria-checked'),'true');
      assert.equal(await p.textContent('#vsName'),'Radio Pop');
    }
    await setSlider('#vmAmount',75);
    await click('#vmEdit');await click('#vmMatch');await setSlider('#vm-air',2);
    if(engine==='chromium')await p.screenshot({path:'mic-detail.png'});
    await click('#vmBack');
    await click('#vmMix');
    assert.ok(await p.isVisible('#vmManual'));assert.ok(!await p.isVisible('#vs-body'));
    assert.equal(await p.inputValue('#vm-air'),'2');
    assert.ok(!await p.isChecked('#vmMatch'));
    await click('#vmOn');
    assert.ok(await p.isDisabled('#vsApply'));assert.equal(await p.inputValue('#vmModel'),'');
    await click('#vmOn');assert.equal(await p.inputValue('#vmModel'),'u87');
    await setSlider('#vmAmount',0);assert.ok(await p.isDisabled('#vsApply'));
    await setSlider('#vmAmount',75);
    if(engine==='chromium')await p.screenshot({path:'mic-only.png'});
    await click('#vsApply');await applied();
    await p.evaluate(async()=>{
      const mic={...VocalDSP.model(),match:false,amount:75,air:2};
      const expected=new VocalDSP.Chain({...VocalDSP.presets[0].settings,mic,mixEnabled:false}).render(dryTest.pcm.slice());
      const wet=floats(await rpc('pcm',{parts:segment(parts,start,end)}));
      if(wet.length!==expected.length||!wet.every((s,i)=>s===expected[i]))throw Error('Mic-only result differs');
      await act('undo');
      if(JSON.stringify(parts)!==dryTest.parts)throw Error('Mic-only undo');
    });
    await click('[data-act=vocal]');await click('#vmMix');await preview();
    assert.equal(await p.inputValue('#vmModel'),'u87');
    await click('#vsDry');assert.equal(await p.getAttribute('#vsWet','aria-pressed'),'false');
    await click('#vsWet');await click('#vsFit');await p.waitForFunction(()=>!$('#vsFit').disabled);
    await p.selectOption('#vsGroup',{label:'Rap'});await click('#vsList button');
    await click('[data-tab="1"]');await click('[data-tab="2"]');await click('[data-tab="0"]');
    await p.locator('#vs-body').evaluate(e=>{e.value=3.5;e.dispatchEvent(new Event('input'));});
    assert.equal(await p.inputValue('#vs-body + input'),'3.5');
    await click('#vsSave');await p.fill('#vsCustom','Lead test');await click('#vsSaveAs');
    assert.equal(await p.textContent('#vsName'),'Lead test');
    await click('#vsSave');await click('#vsForget');
    assert.equal(await p.textContent('#vsName'),'Radio Pop');
    assert.equal(await p.inputValue('#vmModel'),'u87');
    assert.equal(await p.inputValue('#vmAmount'),'75');
    await click('#vmEdit');assert.equal(await p.inputValue('#vm-air'),'2');await click('#vmBack');
    if(engine==='chromium')await p.screenshot({path:'vocals.png'});
    await click('#vsApply');await applied();
    await p.evaluate(async()=>{
      if(lengthFrames!==dryTest.n||start!==120000||end!==216000)throw Error('Changed timing');
      const wet=floats(await rpc('pcm',{parts:segment(parts,start,end)}));
      const mic={...VocalDSP.model(),amount:75,match:false,air:2};
      const expected=new VocalDSP.Chain({...VocalDSP.presets[0].settings,mic}).render(dryTest.pcm.slice());
      if(!wet.some((s,i)=>s!==dryTest.pcm[i])||!wet.every((s,i)=>s===expected[i]))throw Error('Apply differs from preview DSP');
      await act('undo');
      if(JSON.stringify(parts)!==dryTest.parts)throw Error('Original was not restored');
      await act('classic');
    });
    await click('#mtSwitch');await mt('from');await mt('vocal');
    assert.ok(await p.isChecked('#vsMix'));await preview();await click('#vsMix');
    await click('#vsListen');
    if(engine==='chromium'){
      await click('#vsRecord');assert.ok(await p.isChecked('#vsBed'));await click('#vsStart');
      await p.waitForFunction(()=>recording?.frames>48000);
      await click('#vsMonitor');await click('#vsMonitor');await click('#vsStart');
      await p.waitForFunction(()=>!recording&&!$('#vsApply').disabled);
      assert.equal(await p.locator('.mtRow').count(),3);
      assert.match(await p.textContent('#vsTarget'),/Recording/);
      await preview();
    }
    await p.selectOption('#vmModel','251');
    await click('#vmMix');await click('#vmMix');
    assert.equal(await p.getAttribute('#vmOn','aria-checked'),'true');
    assert.equal(await p.inputValue('#vmModel'),'251');
    console.log('PASS',engine,'7 models, independent switches, mic-only render, chain, saved preset independence and undo');
    const before=await p.evaluate(()=>Multi.vocalTarget().groups[0][0].id);
    await click('#vsApply');await applied();
    assert.notEqual(await p.evaluate(()=>Multi.vocalTarget().groups[0][0].id),before);
    await mt('undo');
    assert.equal(await p.evaluate(()=>Multi.vocalTarget().groups[0][0].id),before);
    assert.deepEqual(errors,[]);console.log('PASS',engine,'Vocal Studio preview, manual mix, presets, save, compare, apply, undo',engine==='chromium'?'and microphone overdub':'');
  }catch(error){
    console.error('Vocal Studio',engine,await p.evaluate(()=>[$('#dialogError')?.textContent,$('#vsReadout')?.textContent,$('#vsTarget')?.textContent,$('#vsPeak')?.textContent,recording?.frames,ctx?.state]).catch(()=>null));throw error;
  }finally{await p.close();}
};
