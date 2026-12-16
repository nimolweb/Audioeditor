const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
// Run in the trusted Wavecut-Web directory extracted from the verified preview.
// Use the same local module paths as the browser worker, with no network.
global.self=global;
global.location={href:'http://127.0.0.1:8754/worker.js'};
function asset(name){
  const url=new URL(name,location.href);
  assert.equal(url.origin,'http://127.0.0.1:8754');
  assert.ok(/^\/(engine|native|worker|ffmpeg-core|opus)\.(wasm|js)$/.test(url.pathname));
  return fs.readFileSync(url.pathname.slice(1));
}
global.fetch=async name=>new Response(asset(name),{headers:{'Content-Type':'application/wasm'}});
global.importScripts=f=>vm.runInThisContext(asset(f).toString(),{filename:f});
(async()=>{
  for(const name of fs.readdirSync('.').filter(f=>f.endsWith('.wasm')))assert.ok(WebAssembly.validate(fs.readFileSync(name)),name);
  console.log('PASS WebAssembly modules');
  importScripts('worker.js');
  const real=await importFile(new Uint8Array(fs.readFileSync('Practice.flac')));
  assert.ok(real.bytes.length>=216000*8);
  const slice=real.bytes.slice(120000*8,216000*8);
  const meta = {name:null,part:null,tags:{title:'សាកល្បង',artist:'Wavecut'},positions:[1,95999,0]};
  const data = Buffer.from(JSON.stringify(meta));
  const header=Buffer.alloc(8);header.writeUInt32LE(0x31564357,0);header.writeUInt32LE(data.length,4);
  const fixture=Buffer.concat([header,data,slice]);
  const restored=await importFile(new Uint8Array(fixture),true);
  assert.deepEqual(restored.meta,meta);
  assert.deepEqual(restored.bytes,slice);
  const {result}=await rust({op:'pack',metadata:meta},restored.bytes);
  const h=Buffer.from(result);
  assert.equal(h.readUInt32LE(),0x31564357);
  const off=8+h.readUInt32LE(4);
  assert.deepEqual(JSON.parse(h.subarray(8,off).toString()),meta);
  assert.deepEqual(h.subarray(off),Buffer.from(slice));
  await assert.rejects(importFile(result.subarray(0,result.length-1),true));
  console.log('PASS legacy header, UTF-8 tags, cursor zero, bit-exact session PCM and truncated file refusal');
  for(const n of [95971,96000,95232,95233,9635]){
    for (const channels of [1,2]){
      const settings={rate:48000,channels,bitrate:128,tags:{title:'សាកល្បង'},format:'m4a'};
      const b=await encode(slice.slice(0,n*8),settings);
      const doc=await importFile(b);
      assert.equal(doc.bytes.length,n*8);
      assert.equal(doc.meta.tags.title,settings.tags.title);
      assert.ok(new Float32Array(doc.bytes.buffer).some(x=>Math.abs(x)>.01));
      if(n===96000 && channels===2){
        const again=await importFile(await encode(doc.bytes,settings));
        assert.equal(again.bytes.length,n*8);
        const tampered=Buffer.from(b);
        const mv= tampered.indexOf('mvhd');
        assert.ok(mv>0);
        tampered.writeUInt32BE(1,mv+20);
        const legacy=await importFile(new Uint8Array(tampered));
        console.log('Conflicting movie header kept',legacy.bytes.length/8,'decoded frames');
        assert.ok(legacy.bytes.length/8>=96000);
      }
      console.log('PASS M4A',channels,n);
    }
  }
  for(const ch of [1,2]){
    const op=await encode(slice,{format:'opus',channels:ch,rate:48000,bitrate:96,tags:{title:'សាកល្បង'}});
    const x=await importFile(op);
    assert.equal(x.bytes.length,96000*8);assert.equal(x.meta.tags.title,'សាកល្បង');
    const a=new Float32Array(slice.buffer),b=new Float32Array(x.bytes.buffer);
    let ab=0,aa=0,bb=0;
    for(let i=0;i<a.length;i++){ab+=a[i]*b[i];aa+=a[i]**2;bb+=b[i]**2;}
    const corr=ab/(aa*bb)**.5;
    console.log('speech reimport',ch,'channels, frames',x.bytes.length/8,'correlation',corr);
    assert.ok(corr>.9);

    for(const n of [1,648,649,960,96000,96649]){
      const b=await encode(new Uint8Array(n*8),{format:'opus',bitrate:64,channels:ch,rate:48000,tags:{title:'សាកល្បង'}});
      const out=require('node:child_process').execFileSync('ffmpeg',['-v','error','-i','pipe:0','-f','f32le','-ar','48000','-ac','2','pipe:1'],{input:b});
      assert.equal(out.byteLength,n*8);
      assert.ok(Buffer.from(b).includes(Buffer.from('សាកល្បង')));
    }
  }
  console.log('PASS packaged WASM encoder with external FFmpeg, 12 mono and stereo length and Khmer checks');
})().catch(e=>{console.error(e.message,e.stack?.slice(-550));process.exitCode=1});
