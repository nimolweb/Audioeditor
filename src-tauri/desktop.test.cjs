'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const WavecutPlatform = require('../app/platform.js');
const code = fs.readFileSync(path.join(__dirname, 'desktop.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function bootstrap(invoke) {
  const errors = [];
  const scope = {
    window: {__TAURI__: {core: {invoke}}},
    WavecutPlatform, busy: false, recording: false,
    $: () => ({open:false}), showError: e => errors.push(e.message)
  };
  const desktop = vm.runInNewContext(code+'\nWavecutDesktop', scope);
  const platform = WavecutPlatform.create(desktop.transport, scope.showError);
  scope.act = op => platform.request(op);
  return {desktop, platform, scope, errors};
}

test('finish or cancel a render before releasing its source', async () => {
  const order = [], progress = [];
  let finish;
  const {desktop, platform, errors} = bootstrap(async (cmd, {message}) => {
    assert.equal(cmd, 'wavecut_request');
    const {op, seq} = JSON.parse(message);
    order.push(op);
    if (op === 'effect') {
      desktop.progress(seq, 5);
      desktop.progress(seq, 1);
      await new Promise(resolve => {finish = resolve;});
      return {seq, error:'Cancelled'};
    }
    if (op === 'cancel') finish();
    return {seq, result:null};
  });
  const render = platform.request('effect', {}, undefined, p => progress.push(p));
  await tick();
  platform.notify('release', {keep:[]});
  platform.notify('cancel');
  await assert.rejects(render, /Cancelled/);
  await tick();
  assert.deepEqual(order, ['effect','cancel','release']);
  assert.deepEqual(progress, [5]);
  assert.deepEqual(errors, []);
});

test('drop grants stay single use and never serialize a File or path', async () => {
  const messages = [];
  const {desktop, platform, scope, errors} = bootstrap(async (_, {message}) => {
    const m = JSON.parse(message);
    messages.push(m);
    return {seq:m.seq, result:null};
  });
  await desktop.drop(7);
  assert.deepEqual(messages, [{seq:1, op:'drop', grant:7}]);
  await assert.rejects(platform.request('drop'), /again/);
  await assert.rejects(platform.request('drop', {}, {path:'/tmp/file'}), /host-issued/);
  scope.recording = true;
  await desktop.drop(8);
  assert.equal(messages.length, 1);
  assert.deepEqual(errors, []);
});

test('a rejected action does not block subsequent messages', async () => {
  const {platform} = bootstrap(async (_, {message}) => {
    const m = JSON.parse(message);
    if (m.op === 'open') throw Error('denied');
    return {seq:m.seq, result:false};
  });
  await assert.rejects(platform.request('open'), /denied/);
  assert.equal(await platform.request('ready'), false);
});

test('cancel skips a queued render without cancelling a later retry', async () => {
  const order = [];
  let finish;
  const {platform} = bootstrap(async (_, {message}) => {
    const {op, seq} = JSON.parse(message);
    order.push(op);
    if (op === 'pcm') await new Promise(resolve => {finish = resolve;});
    return {seq, result:op};
  });
  const read = platform.request('pcm');
  await tick();
  const effect = platform.request('effect');
  platform.notify('cancel');
  platform.notify('release', {keep:[]});
  const retry = platform.request('effect');
  finish();
  assert.equal(await read, 'pcm');
  await assert.rejects(effect, /Cancelled/);
  assert.equal(await retry, 'effect');
  assert.deepEqual(order, ['pcm','cancel','release','effect']);
});
