const {test}=require('node:test'),assert=require('node:assert/strict');
const {plan}=require('../src-tauri/export.js');
const options={frames:48000*5400,format:'m4a',rate:48000,channels:1,bitrate:64};
test('90-minute uploads include mux overhead and refuse an impossible size',()=>{
  for(const format of ['m4a','opus'])for(const target of [30,50]){
    const result=plan({...options,format,target});
    assert.equal(result.error,'');assert.equal(result.maxBytes,target*1e6);
    assert.ok(result.bytes<target*1e6&&result.bytes>target*9e5);
    assert.ok(result.bitrate>=(target===30?39:67));
  }
  assert.match(plan({...options,target:10}).error,/too small/);
  assert.match(plan({...options,target:30,channels:2}).warning,/stereo/);
  assert.match(plan({...options,frames:345600000,target:30}).error,/too small/);
});
test('size baseline and warnings distinguish speech, stereo and archive',()=>{
  const p=plan(options);assert.ok(p.savings===96&&p.bytes>43e6&&p.bytes<45e6);
  assert.match(p.warning,/Mono/);
  assert.match(plan({...options,channels:2,format:'flac'}).warning,/Lossless/);
  assert.equal(plan({...options,channels:2,format:'wav'}).savings,0);
});
