/* THS Mini Studio v0.6 — real, dependency-injected editor state bridge.
 * The renderer and exporter are separate modules; no DOM required for state tests. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.ThsStudioVideoBridge=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const abortError=()=>Object.assign(new Error('Операция отменена'),{name:'AbortError'});
 const freeze=t=>Object.freeze({...t,clips:Object.freeze(t.clips.map(c=>Object.freeze({...c,transition:Object.freeze({...c.transition}),...(c.visual?{visual:Object.freeze({...c.visual})}:{})}))),...(t.audioClips?.length?{audioClips:Object.freeze(t.audioClips.map(c=>Object.freeze({...c})))}:{}),...(t.titleClips?.length?{titleClips:Object.freeze(t.titleClips.map(c=>Object.freeze({...c})))}:{}),...(t.markClips?.length?{markClips:Object.freeze(t.markClips.map(c=>Object.freeze({...c})))}:{}),...(t.overlayClips?.length?{overlayClips:Object.freeze(t.overlayClips.map(c=>Object.freeze({...c})))}:{})});
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function create({timelineApi:V,media,renderer,exporter,clock={now:()=>performance.now(),raf:fn=>requestAnimationFrame(fn),cancel:id=>cancelAnimationFrame(id)},historyLimit=50}){
  if(!V||!media||!renderer||!exporter)throw Error('Нет компонентов видеоредактора');
  let timeline=freeze(V.empty()),layout=V.layout(timeline),revision=0,timelineRevision=0;
  let selectedClipId=null,playheadMs=0,status='idle',undo=[],redo=[],gesture=null;
  let listeners=new Set(),frameReq=0,frameAbort=null,playRun=0,raf=null,disposed=false,exportAbort=null,jobId=0;
  const imports=new Map();let importGeneration=0;
  const state=()=>Object.freeze({revision,timelineRevision,timeline,selectedClipId,playheadMs,layout,status,canUndo:undo.length>0,canRedo:redo.length>0});
  function emit(event){for(const fn of [...listeners])try{fn(event)}catch(e){console.error(e)}}
  function publish(){revision++;emit({type:'state',state:state()});return state()}
  function report(operation,e){emit({type:'error',operation,code:e?.name==='AbortError'?'ABORTED':'FAILED',message:e?.message||String(e)})}
  function available(){if(disposed)throw Error('Редактор закрыт');if(status==='exporting')throw Error('Экспорт выполняется');if(status==='loading')throw Error('Проект загружается')}
  function remember(t){undo.push(t);if(undo.length>historyLimit)undo.shift();redo=[]}
  function invalidateFrame(){frameAbort?.abort();frameAbort=null;frameReq++}
  function stopPlayback(){
   playRun++;if(raf!==null){clock.cancel(raf);raf=null}
   renderer.stopPlayback?.();invalidateFrame();
   if(status==='playing'||status==='seeking'){status='idle';return true}return false;
  }
  function install(next){
   if(same(timeline,next))return false;
   timeline=freeze(V.normalize(next));layout=V.layout(timeline);timelineRevision++;
   if(!timeline.clips.some(c=>c.id===selectedClipId))selectedClipId=null;
   playheadMs=Math.min(playheadMs,layout.durationMs);return true;
  }
  function finishGesture(){if(gesture){if(!same(gesture.before,timeline))remember(gesture.before);gesture=null}}
  async function frameAt(ms,playing=false){
   invalidateFrame();const requestId=frameReq,controller=new AbortController();frameAbort=controller;
   const expectedRevision=revision,expectedTimelineRevision=timelineRevision,L=layout;
   const actualMs=L.durationMs?Math.min(ms,L.durationMs-1):0;
   try{
    await renderer.renderFrame(L,actualMs,{signal:controller.signal,revision:expectedRevision,requestId,playing});
    if(controller.signal.aborted||requestId!==frameReq||expectedTimelineRevision!==timelineRevision||disposed)return {requestId,revision:expectedRevision,timeMs:ms,status:'superseded'};
    if(!playing&&status==='seeking'){status='idle';publish()}
    const result={requestId,revision:expectedRevision,timeMs:ms,status:'ready'};emit({type:'frame',...result});return result;
   }catch(e){
    if(controller.signal.aborted||requestId!==frameReq||e?.name==='AbortError'||disposed)return {requestId,revision:expectedRevision,timeMs:ms,status:'superseded'};
    stopPlayback();status='error';publish();
    const result={requestId,revision:expectedRevision,timeMs:ms,status:'error',message:e?.message||String(e)};emit({type:'frame',...result});return result;
   }finally{if(frameAbort===controller)frameAbort=null}
  }
  function seek(ms){
   available();if(!Number.isFinite(ms))return Promise.reject(Error('Неверное время'));
   stopPlayback();playheadMs=Math.max(0,Math.min(layout.durationMs,Math.round(ms)));
   status='seeking';publish();return frameAt(playheadMs);
  }
  function dispatch(cmd){
   try{
    available();if(!cmd||typeof cmd.type!=='string')throw Error('Нет команды');
    const id=cmd.id??cmd.clipId,kind=cmd.type;let next=timeline;
    if(kind!=='trim'||(gesture&&gesture.id!==id))finishGesture();
    switch(kind){
     case 'insert':{
      const c=cmd.clip,m=imports.get(c?.mediaId);
      if(!m||m.kind!==(c.kind??'video')||m.durationMs!==(c.kind==='image'?null:c.sourceDurationMs))throw Error('Несовместимый или отсутствующий исходник');
      next=V.insert(timeline,c,cmd.index);break}
     case 'insertAudio':{
      const c=cmd.clip,m=imports.get(c?.mediaId);
      if(!m||m.kind!=='audio'||m.durationMs!==c.sourceDurationMs)throw Error('Аудиоисточник отсутствует');
      next=V.insertAudio(timeline,c);break}
     case 'insertMark':next=V.insertMark(timeline,cmd.mark);break;
     case 'updateMark':next=V.updateMark(timeline,id,cmd.patch);break;
     case 'removeMark':next=V.removeMark(timeline,id);break;
     case 'insertOverlay':{
      const c=cmd.clip,m=imports.get(c?.mediaId);if(!m||m.kind!==c.kind||m.durationMs!==c.sourceDurationMs)throw Error('Исходник наложения отсутствует');next=V.insertOverlay(timeline,c);break}
     case 'updateOverlay':next=V.updateOverlay(timeline,id,cmd.patch);break;
     case 'removeOverlay':next=V.removeOverlay(timeline,id);break;
     case 'setSpeed':next=V.setSpeed(timeline,id,cmd.speed);break;
     case 'clipSettings':next=V.setVisual(timeline,id,cmd.visual);if(cmd.speed!==undefined)next=V.setSpeed(next,id,cmd.speed);break;
     case 'applyTemplate':next=timeline;for(const c of timeline.clips)if(c.kind==='image'&&!c.visual)next=V.setVisual(next,c.id,{fit:'contain',motion:'zoom-in'});if(cmd.titles?.length)next=V.insertTitles(next,cmd.titles);break;
     case 'insertTitles':next=V.insertTitles(timeline,cmd.titles);break;
     case 'setVisual':next=V.setVisual(timeline,id,cmd.visual);break;
     case 'insertTitle':next=V.insertTitle(timeline,cmd.title);break;
     case 'updateTitle':next=V.updateTitle(timeline,id,cmd.patch);break;
     case 'removeTitle':next=V.removeTitle(timeline,id);break;
     case 'updateAudio':next=V.updateAudio(timeline,id,cmd.patch);break;
     case 'removeAudio':next=V.removeAudio(timeline,id);break;
     case 'trim': next=V.trim(timeline,id,cmd.inMs,cmd.outMs);break;
     case 'split':next=V.split(timeline,id,cmd.sourceMs,cmd.newId);break;
     case 'move':next=V.move(timeline,id,cmd.toIndex);break;
     case 'remove':next=V.remove(timeline,id);break;
     case 'audio':next=V.audio(timeline,id,cmd.volume,cmd.muted);break;
     case 'transition':next=V.transition(timeline,id,cmd.transitionType,cmd.durationMs);break;
     case 'undo':if(!undo.length)return state();next=undo.pop();redo.push(timeline);break;
     case 'redo':if(!redo.length)return state();next=redo.pop();undo.push(timeline);break;
     default:throw Error('Неизвестная команда: '+kind);
    }
    const before=timeline,changed=!same(before,next);
    if(kind==='trim'&&cmd.commit===false){if(!gesture)gesture={id,before}}
    else if(kind==='trim'&&gesture){if(!same(gesture.before,next))remember(gesture.before);gesture=null}
    else if(changed&&kind!=='undo'&&kind!=='redo')remember(before);
    if(changed){stopPlayback();install(next);status='seeking';publish();void frameAt(playheadMs)}
    else publish();
    return state();
   }catch(e){report(cmd?.type||'dispatch',e);return state()}
  }
  async function importMedia(file,options={}){
   available();const generation=importGeneration,m=await media.importMedia(file,options);
   if(disposed||generation!==importGeneration||options.signal?.aborted){media.remove?.(m?.mediaId);throw abortError()}
   if(!m||typeof m.mediaId!=='string'||imports.has(m.mediaId)||!['image','video','audio'].includes(m.kind)||
      (m.kind==='audio'?m.width!==0||m.height!==0:!(m.width>0&&m.height>0))|| (m.kind==='image'?m.durationMs!==null:!Number.isSafeInteger(m.durationMs)||m.durationMs<V.LIMITS.MIN_CLIP_MS)||(m.kind==='audio'&&m.durationMs>V.LIMITS.MAX_AUDIO_SOURCE_MS)){
    if(m&&!imports.has(m.mediaId))media.remove?.(m.mediaId);throw Error('Некорректные метаданные');
   }
   const info=Object.freeze({...m});imports.set(info.mediaId,info);return info;
  }
  async function play(){
   available();finishGesture();if(!layout.durationMs||status==='playing')return;
   const start=playheadMs>=layout.durationMs?0:playheadMs;
   stopPlayback();const run=++playRun;playheadMs=start;status='playing';publish();
   try{await renderer.startPlayback?.()}catch(e){if(run===playRun){stopPlayback();status='error';publish();report('play',e)}return}
   if(run!==playRun)return;const t0=clock.now();
   const step=async()=>{
    if(run!==playRun||status!=='playing')return;
    playheadMs=Math.min(layout.durationMs,start+Math.max(0,Math.floor(clock.now()-t0)));
    publish();await frameAt(playheadMs,true);
    if(run!==playRun||status!=='playing')return;
    if(playheadMs>=layout.durationMs){stopPlayback();publish();void frameAt(playheadMs);return}
    raf=clock.raf(step);
   };await step();
  }
  function pause(){if(disposed||status==='exporting')return;const changed=stopPlayback();if(changed){publish();void frameAt(playheadMs)}}
  function select(id){available();if(id!==null&&!timeline.clips.some(c=>c.id===id))return;if(selectedClipId!==id){selectedClipId=id;publish()}}
  async function exportVideo(options={}){
   available();finishGesture();if(!layout.durationMs)throw Error('Таймлайн пуст');
   stopPlayback();const external=options.signal,controller=new AbortController(),id=++jobId;exportAbort=controller;
   const abort=()=>controller.abort();if(external?.aborted)abort();external?.addEventListener('abort',abort,{once:true});
   const snapshot=layout;status='exporting';publish();
   try{
    if(controller.signal.aborted)throw abortError();
    const result=await exporter.exportVideo(snapshot,{...options,signal:controller.signal,onProgress:(progress,stage)=>emit({type:'export-progress',jobId:id,progress,stage})});
    if(controller.signal.aborted)throw abortError();
    if(!result?.blob||!result.blob.size)throw Error('Пустой файл');
    return result;
   }finally{
    external?.removeEventListener('abort',abort);if(exportAbort===controller)exportAbort=null;
    if(!disposed){status='idle';publish();void frameAt(playheadMs)}
   }
  }
  function snapshotProject(){
   return {version:1,timeline,selectedClipId,playheadMs,media:media.files([...timeline.clips,...(timeline.audioClips||[]),...(timeline.overlayClips||[])].map(c=>c.mediaId))};
  }
  async function restoreProject(data,{signal}={}){
   available();if(signal?.aborted)throw abortError();
   if(data?.version!==1||!Array.isArray(data.media))throw Error('Неверная версия монтажа');
   const next=freeze(V.normalize(data.timeline)),nextLayout=V.layout(next),needed=new Set([...next.clips,...(next.audioClips||[]),...(next.overlayClips||[])].map(c=>c.mediaId)),metadata=new Map();
   for(const x of data.media){
    if(!x||typeof x.mediaId!=='string'||metadata.has(x.mediaId)||!needed.has(x.mediaId))throw Error('Неверный список исходников');
    metadata.set(x.mediaId,x);
   }
   for(const c of [...next.clips,...(next.audioClips||[]).map(a=>({...a,kind:'audio'})),...(next.overlayClips||[])]){const x=metadata.get(c.mediaId);if(!x||x.kind!==c.kind||x.durationMs!==c.sourceDurationMs)throw Error('Исходник не соответствует клипу')}
   stopPlayback();importGeneration++;status='loading';publish();let staged;
   try{
    staged=await media.prepareRestore(data.media,{signal});if(disposed||signal?.aborted)throw abortError();
    staged.commit();imports.clear();for(const meta of staged.metadata)imports.set(meta.mediaId,Object.freeze({...meta}));
    timeline=next;layout=nextLayout;timelineRevision++;undo=[];redo=[];gesture=null;
    selectedClipId=next.clips.some(c=>c.id===data.selectedClipId)?data.selectedClipId:null;
    playheadMs=Number.isSafeInteger(data.playheadMs)?Math.min(nextLayout.durationMs,Math.max(0,data.playheadMs)):0;
    status='seeking';publish();void frameAt(playheadMs);return staged.metadata;
   }catch(e){if(!disposed){status='idle';publish();void frameAt(playheadMs)}throw e}
   finally{staged?.dispose()}
  }
  function dispose(){if(disposed)return;disposed=true;stopPlayback();exportAbort?.abort();renderer.dispose?.();media.dispose?.();imports.clear();listeners.clear()}
  function replaceTimeline(nextTimeline){
   available();
   const next=V.normalize(nextTimeline);
   for(const c of [...next.clips,...(next.audioClips||[]).map(a=>({...a,kind:'audio'})),...(next.overlayClips||[])]){
    const m=imports.get(c.mediaId);if(!m||m.kind!==c.kind||m.durationMs!==c.sourceDurationMs)throw Error('Исходник не соответствует клипу');
   }
   finishGesture();if(same(timeline,next))return state();
   remember(timeline);stopPlayback();install(next);status='seeking';publish();void frameAt(playheadMs);return state();
  }
  const waveformPeaks=(mediaId,bars=28)=>media.waveformPeaks?media.waveformPeaks(mediaId,bars):null;
  const setSafeArea=enabled=>{available();renderer.setSafeArea?.(Boolean(enabled));return seek(playheadMs)};
  return Object.freeze({getState:state,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},dispatch,select,seek,play,pause,
   waveformPeaks,beatGrid:(id,inMs,outMs)=>media.beatGrid?media.beatGrid(id,inMs,outMs):Promise.reject(Error('Анализ музыки недоступен')),setSafeArea,replaceTimeline,
   importMedia,snapshotProject,restoreProject,exportCapabilities:()=>exporter.capabilities(),exportVideo,attachCanvas(canvas){renderer.attach(canvas);void frameAt(playheadMs)},dispose});
 }
 return Object.freeze({create});
});
