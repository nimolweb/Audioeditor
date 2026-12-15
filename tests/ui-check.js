(async()=>{
 const notes=[],fail=[],assert=(x,msg)=>{if(!x)throw new Error(msg);notes.push(msg);};
 const pause=n=>new Promise(resolve=>setTimeout(resolve,n));
 window.onerror=(m,src,line)=>{fail.push(m+' '+src+':'+line);};
 window.onunhandledrejection=e=>fail.push(e.reason?.stack||String(e.reason));
 try{
 await pause(550);
 await act('classic');
 const wait=async check=>{for(let i=0;i<500;i++){if(check())return;await pause(60);}throw Error('Timed out: '+check+' '+($('#dialogError')?.textContent||''));};
 const checkButtons=label=>{
   const buttons=$$('button');
   const bad=buttons.filter(button=>{
     const css=getComputedStyle(button);
     return ['Top','Bottom','Left','Right'].some(side=>{
       const edge='border'+side;
       return css[edge+'Width']!=='2px'||css[edge+'Style']!=='solid'||
         css[edge+'Color']==='rgba(0, 0, 0, 0)'||css[edge+'Color']===css.backgroundColor;
     });
   });
   assert(!bad.length,label+' checks all '+buttons.length+' button borders '+bad.map(el=>el.id||el.dataset.act||el.textContent).join(' '));
   assert($('header').scrollWidth<=$('header').clientWidth+1,label+' header fits');
 };
 const checkBorders=async theme=>{
   await work('Opening audio…',async()=>{
     await wait(()=>$('#busy').open);
     const edges=['Top','Right','Bottom','Left'];
     const solid=(style,edge)=>style['border'+edge+'Width']==='2px'&&style['border'+edge+'Style']==='solid';
     for(const selector of ['#busy','#busy [data-act="cancel"]','#popup','#drop','#modal']){
       const style=getComputedStyle($(selector));
       assert(edges.every(edge=>solid(style,edge)),theme+' solid 2px frame on '+selector);
     }
     const unexpected=[];
     for(const el of $$('body *')){
       if(!el.getClientRects().length)continue;
       const style=getComputedStyle(el);
       if(edges.some(edge=>parseFloat(style['border'+edge+'Width'])>0&&!solid(style,edge)))unexpected.push(el.id||el.tagName);
     }
     assert(!unexpected.length,theme+' visible borders use the shared width and style '+unexpected.join(', '));
     await pause(120);await rpc('shot',{name:'borders-'+theme});
   });
   for(const el of [wave,overview]){
     const left=el.getBoundingClientRect().left+el.clientLeft;
     assert(relativeX(el,left)===0&&relativeX(el,left+el.clientWidth)===1,theme+' exact '+el.id+' pointer range');
   }
 };
 await rpc('shot',{name:'empty'});
 for(const theme of ['classic','modern']){
   await act(theme);await pause(220);
   $('nav [data-menu="View"]').click();await pause(120);
   checkButtons(theme+' View, Open audio and Record');
   await rpc('shot',{name:'buttons-'+theme});
   hideMenu();
 }
 await act('classic');
 const updateKey='wavecut.updateSource.portable';
 localStorage.removeItem(updateKey);
 $('nav [data-menu="Help"]').click();
 const updatesButton=$('#popup [data-act="updates"]');
 assert(updatesButton&&!updatesButton.disabled,'Check for Updates in Help with no audio');
 await pause(160);await rpc('shot',{name:'help'});
 updatesButton.click();
 const stateIs=s=>$('#updateBox')?.dataset.state===s;
 await wait(()=>stateIs('current')||stateIs('error'));
 checkButtons('Update dialog');
 assert(stateIs('current')&&$('#saveRelease').hidden,'Default release matches the running version');
 await pause(200);await rpc('shot',{name:'updates'});
 const field=$('#releaseSource'),defaultSource=field.value;
 const change=path=>{
   $('#releaseSettings').open=true;
   field.value=path;field.dispatchEvent(new Event('input'));
   $('#recheck').click();
 };
 change(defaultSource.replace('wavecut-update.json','check\\future.json'));
 await wait(()=>stateIs('available')||stateIs('error'));
 assert(stateIs('available')&&!$('#saveRelease').hidden&&$('#releaseDetail').textContent.includes('<b>')&&!$('#releaseDetail b'),'Newer release offers a ZIP and plain text notes');
 const good=field.value;
 change(defaultSource+'.missing.json');
 await wait(()=>stateIs('error'));
 assert($('#saveRelease').hidden&&localStorage.getItem(updateKey)===good,'Missing source shows error and keeps previous location');
 $('#resetSource').click();$('#recheck').click();
 await wait(()=>stateIs('current'));
 assert(!localStorage.getItem(updateKey),'Default source restored');
 $('#modal').close();await pause(100);
 await openFile('demo');
 const original=lengthFrames;
 assert(original>RATE*10,'practice clip loaded');
 start=cursor=Math.round(2.65*RATE);end=start+4*RATE;refresh();await pause(450);await rpc('shot',{name:'editor'});
 assert(classicView()&&$('#studio').clientHeight>0&&$('aside').hidden,'Classic layout');
 await checkBorders('classic');
 await initAudio();out.gain.value=0;
 const initial=parts[0].id;
 $('#voiceSettings').click();
 await wait(()=>$('#modal').open);
 await pause(180);await rpc('shot',{name:'cleaner'});
 $('#preview').click();await wait(()=>running?.preview);
 assert(preview.length===4*RATE&&parts[0].id===initial,'RNNoise preview leaves timeline alone');
 $('#apply').click();await wait(()=>!busy&&pointer===1);
 assert(lengthFrames===original&&parts.length===3&&parts[0].id===initial&&parts[2].id===initial,'RNNoise affects selected audio only');
 await act('undo');assert(parts[0].id===initial,'Undo RNNoise');
 await act('clear');$('#quickClean').click();await wait(()=>busy);
 await pause(650);await rpc('shot',{name:'cleaning'});
 await wait(()=>!busy&&pointer===1);assert(parts[0].id!==initial&&lengthFrames===original,'One-click RNNoise on full audio');
 await act('undo');start=cursor=Math.round(2.65*RATE);end=start+4*RATE;refresh();
 const switchView=async (from,to)=>{
   const editState=[pointer,timeline.length,start,end,cursor,lengthFrames,parts[0].id].join(',');
   $('nav [data-menu="View"]').click();
   const choice=theme=>$('#popup [data-act="'+theme+'"]');
   assert(choice(from).textContent.includes('✓')&&!choice(to).disabled,'View marks '+from+' and offers '+to);
   await pause(180);await rpc('shot',{name:'view-'+from});
   choice(to).click();await pause(300);
   assert(classicView()===(to==='classic')&&localStorage.getItem('wavecut.theme')===to,'View selects and remembers '+to);
   assert(editState===[pointer,timeline.length,start,end,cursor,lengthFrames,parts[0].id].join(','),'Switch to '+to+' preserves audio, selection and history');
 };
 await switchView('classic','modern');await rpc('shot',{name:'modern'});
 assert(!classicView()&&$('#analysis').closest('article')&&!$('aside').hidden,'Original theme restored');
 checkButtons('Modern controls and effects');
 await checkBorders('modern');
 await act('about');$('#aboutUpdates').click();
 await wait(()=>stateIs('current'));
 assert(parts[0].id===initial&&lengthFrames===original,'Modern theme About checks without altering the edit');
 $('#modal').close();await pause(100);
 await switchView('modern','classic');
 edit('cut');assert(lengthFrames===original-4*RATE,'cut');
 edit('paste');assert(lengthFrames===original,'paste');
 await act('undo');assert(lengthFrames===original-4*RATE,'undo');
 await act('redo');assert(lengthFrames===original,'redo');
 await act('zoomSelection');assert(span()===4*RATE,'zoom selection');
 await act('fit');
 await effectDialog('eq20');await pause(300);await rpc('shot',{name:'eq'});$('#modal').close();await pause(80);
 exportAudio();await pause(300);await rpc('shot',{name:'export'});$('#modal').close();await pause(80);
 const before=segment(parts,0,2*RATE);
 for(const [key,[title,icon,group,...params]] of Object.entries(effects)){
  let args=params.map(p=>Array.isArray(p[1])?p[2]||0:p[4]);
  if(key==='eq10'||key==='eq20')args=Array(+key.slice(2)).fill(1);
  if(key==='parametric')args=[120,2,1,1000,-3,1,6500,1,1];
  try{
    const piece=await rpc('effect',{effect:key,args,parts:before,mix:before});
    assert(piece.length>0,key+' '+piece.length);
  }catch(err){fail.push(key+' '+err.message);}
 }
 collect(); await pause(100);
 await act('tags');$('#tag-title').value='Audio test';$('#apply').click();await pause(150);
 assert(tags.title==='Audio test','tag dialog');
 await act('fx-gain');$('#apply').click();await pause(100);
 for(let i=0;i<40&&busy;i++)await pause(100);
 assert(timeline[pointer].label==='Gain','effect applied to timeline');
 await act('undo');await act('redo');
 assert(timeline[pointer].label==='Gain','undo and redo applied effect');
 await initAudio(); out.gain.value=0;
 await play(); await pause(3300);
 assert(running&&cursor>start+3*RATE,'gapless chunk scheduling advances beyond 3 seconds');
 stop(false);
 assert(!running,'pause');
 start=cursor=RATE;end=RATE+12000;loop=true;await play();await pause(600);
 assert(running&&cursor>=start&&cursor<end,'short selection loop');stop(false);loop=false;
 const stream=ctx.createMediaStreamDestination();
 let buf=ctx.createBuffer(2,4800,RATE);
 buf.getChannelData(0)[0]=.03;
 const src=ctx.createBufferSource();src.buffer=buf;src.loop=true;src.connect(stream);src.start();
 navigator.mediaDevices.getUserMedia=async()=>stream.stream;
 await startRecording();await pause(520);await finishRecording(false);src.stop();
 assert(timeline[pointer].label==='Record'&&end-start>RATE*.1,'simulated recording');
 await rpc('compact');await pause(450);await rpc('shot',{name:'compact'});
 checkButtons('Classic compact');
 assert(document.body.scrollWidth<=innerWidth,'compact width');
 assert($('#commandRow').getBoundingClientRect().right<$('#timeColumn').getBoundingClientRect().left&&$('#commandRow').scrollWidth<=$('#commandRow').clientWidth+1,'No compact console overlap');
 await act('modern');await pause(220);checkButtons('Modern compact');await rpc('shot',{name:'compact-modern'});
 await act('classic');
 await pause(250);
 }catch(e){fail.push(e.stack||String(e));}
 native.postMessage({op:'done',data:JSON.stringify({notes,fail},null,2)});
})();
