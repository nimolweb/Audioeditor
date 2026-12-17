// Compiled only into the native-smoke test binary. No extra IPC command.
(async () => {
  function check(value, message) {
    if (!value) throw new Error(message);
  }
  async function finish(name) {
    // Drain paints and state notices before requesting a normal window close.
    // The last theme switch queues PCM reads that may still own the editor.
    if (typeof platform !== 'undefined') await platform.request('updateInfo');
    return window.__TAURI__.core.invoke('wavecut_request', {
      message: JSON.stringify({op:'state', data:'clean', name:'WAVECUT-TEST-'+name})
    });
  }
  try {
    check(platform.kind === 'tauri', 'bootstrap');
    check((await rpc('updateInfo')).version.startsWith('1.3.'), 'version');
    await act('audioCheck');
    check($('#modal').open && $('#checkMic') && $('#checkStop').hidden && !recording,'device check idle');
    const deviceClosed=new Promise(resolve=>$('#modal').addEventListener('close',resolve,{once:true}));
    $('#modal [data-close]').click();await deviceClosed;
    check(!lengthFrames && !recording && !busy,'device check left editor unchanged');
    await openFile('demo');
    check(lengthFrames > 480000, 'demo');
    const original = lengthFrames;
    check(!allowed('url') && !allowed('updates'), 'disabled network controls');
    const shortcut = $('#edit [data-act=undo]').title.startsWith('Undo (Cmd+') ? 'metaKey' : 'ctrlKey';
    document.body.dispatchEvent(new KeyboardEvent('keydown', {key:'a', [shortcut]:true, bubbles:true}));
    check(start === 0 && end === original, 'select all shortcut');
    for (const theme of ['classic','modern']) {
      await act(theme);
      check(classicView() === (theme === 'classic'), theme);
      await drawWave();
      await drawAnalysis();
      await drawOverview();
      check($('#plot').width > 0 && $('#plot').height > 0, 'canvas');
    }
    start = 120000; end = 216000; cursor = start;
    const selection = segment(parts,start,end);
    const data = floats(await rpc('pcm',{parts:selection}));
    check(data.length === 192000 && data.some(x=>Math.abs(x)>0.01), 'speech');
    // Verify Web Audio channel reconstruction without playing audio to a device.
    const offline = new OfflineAudioContext(2,8192,RATE);
    const buffer = offline.createBuffer(2,8192,RATE);
    for (let c=0;c<2;c++) {
      const channel = buffer.getChannelData(c);
      for(let i=0;i<8192;i++) channel[i] = data[2*i+c];
    }
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.connect(offline.destination);
    source.start();
    const played = await offline.startRendering();
    for (let c=0;c<2;c++) {
      check(played.getChannelData(c).every((x,i)=>Math.abs(x-data[2*i+c])<1e-6),'offline playback');
    }
    // Run the actual playback scheduler against an offline destination. No
    // speaker or microphone is required on a headless machine.
    const savedInit=initAudio, savedMonitor=monitor;
    const testContext=new OfflineAudioContext(2,12288,RATE);
    try {
      ctx=testContext; out=ctx.createGain(); out.connect(ctx.destination);
      initAudio=async()=>{};monitor=()=>{};
      await play(selection);
      for (let i=0;i<200 && running && running.when===null;i++)
        await new Promise(resolve=>setTimeout(resolve,10));
      check(running && running.nodes.size===1,'scheduler');
      const rendered=await ctx.startRendering();
      for (let c=0;c<2;c++)
        check(rendered.getChannelData(c).slice(1200,9392).every((x,i)=>Math.abs(x-data[2*i+c])<1e-5),'scheduled channel');
    } finally {
      stop(false);initAudio=savedInit;monitor=savedMonitor;ctx=out=null;
    }
    const result = await rpc('effect',{effect:'reverse',parts:selection,args:[]});
    replace('Reverse',start,end,[result]);
    const reversed = floats(await rpc('pcm',{parts:[result]}));
    check(reversed[0] === data[data.length-2], 'sample order');
    await act('undo'); check(pointer===0 && lengthFrames===original, 'undo');
    await act('redo'); check(pointer===1 && lengthFrames===original, 'redo');
    const clean = await rpc('effect',{effect:'rnnoise',parts:[result],args:[100]});
    check(clean.length===result.length,'voice');
    await rpc('recStart');
    await rpc('recBlock',{data:base64(data.slice(0,16384).buffer)});
    const recorded = await rpc('recFinish');
    check(recorded.length===8192,'capture');
    const captured=floats(await rpc('pcm',{parts:[recorded]}));
    check(captured.every((x,i)=>x===data[i]),'recorded samples');
    await rpc('recStart');
    await rpc('recBlock',{data:base64(data.slice(0,2048).buffer)});
    await rpc('recCancel');
    let discarded=false;
    try {await rpc('recFinish');} catch {discarded=true;}
    check(discarded,'discard capture');
    let rejected=false;
    try { await rpc('open',{path:'forbidden'}); } catch { rejected=true; }
    check(rejected, 'renderer path');
    await act('undo');
    await act('copy');
    check(size(clipboard)===96000, 'copy');
    await act('cut');
    check(lengthFrames===original-96000 && cursor===120000, 'cut');
    await act('paste');
    check(lengthFrames===original && end-start===96000 && !allowed('redo'), 'paste and history branch');
    const pasted = floats(await rpc('pcm',{parts:segment(parts,start,end)}));
    check(pasted.length===data.length && pasted.every((v,i)=>v===data[i]), 'paste samples');
    await act('zoomSelection');
    check(Math.abs(span()-96000)<=1 && origin===start, 'zoom selection');
    await act('fit');
    check(span()===original && origin===0, 'fit');
    await act('trim');
    check(lengthFrames===96000, 'trim');
    await act('undo');
    check(lengthFrames===original, 'undo trim');
    await act('redo');
    check(lengthFrames===96000, 'redo trim');
    await act('tags');
    const modal = $('#modal');
    const closed = new Promise(resolve=>modal.addEventListener('close',resolve,{once:true}));
    $('#tag-title').value='សាកល្បង';
    $('#apply').click();
    await closed;
    check(tags.title==='សាកល្បង', 'Khmer title');
    const pending = act('new');
    check(modal.open, 'unsaved changes prompt');
    $('#modal [data-close]').click();
    await pending;
    check(lengthFrames===96000 && tags.title==='សាកល្បង', 'cancel discard');
    await act('classic');
    check(lengthFrames===96000 && tags.title==='សាកល្បង', 'theme preserves edit');
    load({name:'test.wavecut',part:parts[0],positions:[10,20,0],tags});
    check(start===10 && end===20 && cursor===0, 'zero cursor on session load');
    const beforeMix=lengthFrames;
    Multi.enter();await Multi.action('from');await Multi.action('fold',0);
    check($$('.mtRow').length===2 && $('.mtRow').offsetHeight===68 && $$('.mtRow')[1].offsetHeight===176,'track height');
    check($('#mtFreq').clientWidth>0 && $('#mtHeat').clientHeight>0,'multitrack analysis');
    check($('#mtListen').getBoundingClientRect().right<$('#mtFreq').getBoundingClientRect().left &&
      $('#mtFreq').getBoundingClientRect().right<$('#mtHeat').getBoundingClientRect().left,'separate charts');
    $('.mtClip').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
    check($('.mtSelection') && !$('#mt [data-m=cut]').disabled,'select clip');
    await Multi.action('cut');
    check($$('.mtClip').length===1 && $$('.mtRow')[1].querySelector('.mtClip'),'isolated cut');
    await Multi.action('undo');
    check($$('.mtClip').length===2,'restore cut');
    await Multi.action('solo',1);await Multi.action('mute',0);
    check($('.mtRow [data-m=mute]').getAttribute('aria-pressed')==='true','mixer');
    await Multi.action('undo');await Multi.action('redo');Multi.leave();
    check(lengthFrames===beforeMix,'single-track preserved');
    await finish('PASS');
  } catch (error) {
    await finish('FAIL '+String(error.message||error));
  }
})();
