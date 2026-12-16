'use strict';
// Loaded only by the bundled desktop frontend. WebView2 also exposes
// chrome.webview inside Tauri, so the bootstrap must select Tauri explicitly.
const WavecutDesktop = (() => {
  let receive, pendingDrop, tail = Promise.resolve(), generation = 0;
  const jobs = new Set(['effect','open','openTracks','dropTracks','demo','drop','startup','export','save','recFinish']);
  const invoke = (command, {message}) => {
    if (message.op === 'drop') {
      if (!pendingDrop) throw new Error('Drop the file again.');
      message = {...message, grant: pendingDrop};
      pendingDrop = undefined;
    }
    const send = () => window.__TAURI__.core.invoke(command, {message: JSON.stringify(message)});
    // Order clip releases with renders, even if a previous request failed.
    // Cancellation has to reach the active worker immediately.
    if (message.op === 'cancel') {
      generation++;
      return send();
    }
    // A render waiting for a waveform read has no native cancel token yet.
    // Skip that render, preserving queued reads, releases and recording cleanup.
    const queued = generation;
    const result = tail.then(() => {
      if (jobs.has(message.op) && queued !== generation) {
        return {seq: message.seq, error: 'Cancelled'};
      }
      return send();
    });
    tail = result.catch(() => {});
    return result;
  };
  const transport = WavecutPlatform.tauri(invoke, handler => { receive = handler; });
  return Object.freeze({
    transport,
    progress(seq, percent) { receive({seq, percent}); },
    async drop(grant, count=1) {
      if (pendingDrop || busy || recording || $('#modal').open) return;
      if (typeof Multi !== 'undefined' && (Multi.active || count>1)) {
        try { await Multi.importFiles(null,grant); } catch(error){showError(error);}
        return;
      }
      pendingDrop = grant;
      try { await act('drop'); }
      catch (error) { showError(error); }
      finally { pendingDrop = undefined; }
    }
  });
})();

// Reloading the bundled document would orphan unsaved edits and the capture.
if (typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', event => {
    if (event.key === 'F5' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
}
