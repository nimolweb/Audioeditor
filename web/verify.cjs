'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict');
const lib=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('target/wasm32-unknown-unknown/release/wavecut_web.wasm'))).exports;
function processAudio(request,bytes,status){
  const msg=Buffer.from(JSON.stringify(request));
  const a=lib.reserve(bytes.length),b=lib.command(msg.length);
  new Uint8Array(lib.memory.buffer,a,bytes.length).set(bytes);
  new Uint8Array(lib.memory.buffer,b,msg.length).set(msg);
  const code=lib.run();
  const result=Buffer.from(new Uint8Array(lib.memory.buffer,lib.output(),lib.size()));
  assert.equal(code,status,result.toString('utf8',0,24));
  return result;
}
const raw=Buffer.from(new Float32Array([1,-.5,.5,-.25]).buffer);
const flipped=processAudio({op:'effect',effect:'reverse',args:[]},raw,0);
assert.deepEqual(flipped,Buffer.concat([raw.subarray(8),raw.subarray(0,8)]));
const metadata={tags:{title:'សាកល្បង'},positions:[1,2,0]};
const saved=processAudio({op:'pack',metadata},raw,0);
assert.deepEqual(JSON.parse(processAudio({op:'unpack'},saved,1)).positions,metadata.positions);
assert.equal(JSON.parse(processAudio({op:'unpack'},saved,1)).tags.title,metadata.tags.title);
assert.deepEqual(saved.subarray(-16),raw);
processAudio({op:'unpack'},saved.subarray(0,saved.length-1),99);
processAudio({op:'effect',effect:'gain',args:[80]},raw,99);
assert.equal(lib.reserve(110*1024**2),0);
console.log('PASS Rust WASM PCM, session tags and cursor, truncated input, parameter and size limits');
