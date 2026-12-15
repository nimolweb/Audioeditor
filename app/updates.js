'use strict';

async function checkForUpdates(){
  const info=await rpc('updateInfo');
  const key=info.installed?'wavecut.updateSource.installed':'wavecut.updateSource.portable';
  const d=dialog('Check for Updates',`
    <div id="updateBox">
      <div class="row releaseStatus" role="status" aria-live="polite">
        <span id="releaseIcon"></span>
        <div><strong id="releaseTitle"></strong><small id="releaseVersion"></small></div>
      </div>
      <p id="releaseDetail" hidden></p>
      <details id="releaseSettings">
        <summary>Update source <span id="sourceKind"></span></summary>
        <p>Choose a trusted wavecut-update.json file or enter its HTTPS address. Wavecut remembers the last successful source.</p>
        <div class="row">
          <input type="text" id="releaseSource" aria-label="Update source" autocomplete="off" spellcheck="false" placeholder="File path or HTTPS address">
          <button class="outline" id="browseRelease">Browse…</button>
        </div>
        <button id="resetSource">Use default location</button>
      </details>
      <div class="row buttons">
        <button data-close id="closeRelease">Close</button>
        <button class="primary" id="recheck">Check again</button>
        <button class="primary" id="saveRelease" hidden></button>
      </div>
    </div>`);
  const box=$('#updateBox'), source=$('#releaseSource'), settings=$('#releaseSettings');
  const recheck=$('#recheck'), save=$('#saveRelease'), browse=$('#browseRelease'), reset=$('#resetSource');
  const active=()=>d.open&&box.isConnected;
  let pending=false;
  source.value=localStorage.getItem(key)||info.source;
  save.textContent=info.installed?'Save installer…':'Save portable ZIP…';
  function lock(value){
    pending=value;
    source.disabled=browse.disabled=reset.disabled=recheck.disabled=save.disabled=value;
    $('#closeRelease').textContent=value?'Cancel':'Close';
  }
  function status(state,title,detail=''){
    box.dataset.state=state;
    const icon={checking:'RotateCw',saving:'RotateCw',available:'Download',error:'TriangleAlert',ready:'Info',older:'Info'}[state]||'Check';
    $('#releaseIcon').innerHTML=svg(icon);
    $('#releaseTitle').textContent=title;
    $('#releaseVersion').textContent='Wavecut '+info.version+(info.installed?' · Installed':' · Portable');
    $('#releaseDetail').textContent=detail;
    $('#releaseDetail').hidden=!detail;
    const location=source.value.trim();
    $('#sourceKind').textContent=!location?'Choose location':/^https:\/\//i.test(location)?'HTTPS server':'Local file';
    source.title=location;
    save.hidden=state!=='available';
    recheck.className=save.hidden?'primary':'outline';
    recheck.textContent=state==='ready'?'Check now':state==='error'?'Try again':'Check again';
  }
  async function check(){
    if(pending)return;
    const location=source.value.trim();
    lock(true);
    status('checking','Checking for updates…');
    try{
      const release=await rpc('updateCheck',{data:location});
      if(!active())return;
      if(location===info.source)localStorage.removeItem(key);
      else localStorage.setItem(key,location);
      settings.open=false;
      if(release.available){
        status('available','Wavecut '+release.latest+' is available',release.notes);
      }else if(release.latest===info.version){
        status('current','You’re up to date','This source has the same version of Wavecut.');
      }else{
        status('older','Your copy is newer','This source offers Wavecut '+release.latest+'.');
      }
    }catch(e){
      if(active()){status('error','Couldn’t check for updates',e.message);settings.open=true;}
    }finally{if(active())lock(false);}
  }
  function changeSource(value){
    source.value=value;
    status('ready','Check this update source');
    source.focus();
  }
  source.oninput=()=>status('ready','Check this update source');
  source.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();check();}};
  reset.onclick=()=>changeSource(info.source);
  browse.onclick=async()=>{
    try{
      const file=await rpc('updateBrowse');
      if(file&&active()){changeSource(file);await check();}
    }catch(e){if(active())status('error','Couldn’t open the file',e.message);}
  };
  recheck.onclick=check;
  save.onclick=async()=>{
    const title=$('#releaseTitle').textContent,notes=$('#releaseDetail').textContent;
    lock(true);
    status('saving','Saving and verifying the update…');
    try{
      const path=await rpc('updateSave');
      if(!active())return;
      if(!path){status('available',title,notes);return;}
      // Remember the release folder even if the next installer runs from Downloads.
      localStorage.setItem(key,source.value.trim());
      const next=info.installed?'run the saved installer.':'extract the ZIP into a new folder.';
      status('saved','Update saved and verified','Save your edits, close Wavecut and '+next+'\n\n'+path);
    }catch(e){
      if(active())status('error','Couldn’t save the update',e.message);
    }finally{if(active())lock(false);}
  };
  d.onclose=()=>{if(pending&&!d.open)native.postMessage({op:'updateCancel'});};
  await check();
}
