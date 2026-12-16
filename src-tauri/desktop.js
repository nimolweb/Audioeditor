'use strict';
// Loaded only by the bundled desktop frontend. WebView2 also exposes
// chrome.webview inside Tauri, so the bootstrap must select Tauri explicitly.
const WavecutDesktop = (() => {
  let receive, pendingDrop, tail = Promise.resolve();
  const invoke = (command, {message}) => {
    if (message.op === 'drop') {
      if (!pendingDrop) throw new Error('Drop the file again.');
      message = {...message, grant: pendingDrop};
      pendingDrop = undefined;
    }
    const send = () => window.__TAURI__.core.invoke(command, {message: JSON.stringify(message)});
    // Order clip releases with renders, even if a previous request failed.
    // Cancellation has to reach the active worker immediately.
    if (message.op === 'cancel') return send();
    const result = tail.then(send);
    tail = result.catch(() => {});
    return result;
  };
  const transport = WavecutPlatform.tauri(invoke, handler => { receive = handler; });
  return Object.freeze({
    transport,
    progress(seq, percent) { receive({seq, percent}); },
    async drop(grant) {
      if (pendingDrop || busy || recording || $('#modal').open) return;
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
