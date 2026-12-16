// Compiled only into the native-smoke test binary. No extra IPC command.
(async () => {
  function check(value, message) {
    if (!value) throw new Error(message);
  }
  function finish(name) {
    return window.__TAURI__.core.invoke('wavecut_request', {
      message: JSON.stringify({op:'state', data:'clean', name:'WAVECUT-TEST-'+name})
    });
  }
  try {
    check(platform.kind === 'tauri', 'bootstrap');
    check((await rpc('updateInfo')).version.startsWith('1.3.'), 'version');
    await openFile('demo');
    check(lengthFrames > 480000, 'demo');
    const original = lengthFrames;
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
    let rejected=false;
    try { await rpc('open',{path:'forbidden'}); } catch { rejected=true; }
    check(rejected, 'renderer path');
    await act('classic');
    await finish('PASS');
  } catch (error) {
    await finish('FAIL '+String(error.message||error));
  }
})();
