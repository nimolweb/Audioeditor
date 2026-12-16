// Called only from the staged desktop UI. A checkpoint never changes saved state.
const DesktopRecovery = (() => {
  let timer;
  function changed() {
    clearTimeout(timer);
    if (saved===timeline[pointer] || !lengthFrames) {
      rpc('clearSnapshot').catch(()=>notice('Could not clear the local recovery copy.'));
      return;
    }
    function checkpoint() {
      if (running || recording || busy) { timer=setTimeout(checkpoint,2000);return; }
      rpc('snapshot',{parts,tags,positions:[start,end,cursor]}).catch(()=>{
        notice('Recovery unavailable. Save your session and check free disk space.');
      });
    }
    timer=setTimeout(checkpoint,2500);
  }
  async function offer() {
    if (!await rpc('checkRecovery') || lengthFrames || busy || recording || $('#modal').open) return;
    const d=dialog('Recover a session?', '<p>Wavecut closed unexpectedly. Restore the last local copy of your audio, tags and selection?</p>'+
      '<div class="buttons row"><button data-close>Later</button><button id="discardCopy">Discard copy</button><button id="apply" class="primary">Recover</button></div>');
    $('#apply').onclick=async()=>{
      try {
        const doc=await work('Restoring session…',()=>rpc('recover'));
        d.close();load(doc);saved=null;syncDirty();notice('Recovered. Save a session to keep this copy.');
      }catch(e){showError(e);}
    };
    $('#discardCopy').onclick=async()=>{
      try{await rpc('forgetRecovery');d.close();}catch(e){showError(e);}
    };
  }
  return {changed,offer};
})();
