/* THS Mini Studio v0.6 — local video decoder and compositing.
 * Source media never leaves browser; one decoder per simultaneously active layer. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ThsVideoMedia=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const abortError=()=>Object.assign(new Error('Операция отменена'),{name:'AbortError'});
 function check(signal){if(signal?.aborted)throw abortError()}
 function waitFor(el,events,predicate,signal,timeout=12000){
  check(signal);if(predicate())return Promise.resolve();
  return new Promise((resolve,reject)=>{
   let timer;
   function clear(){clearTimeout(timer);for(const ev of events)el.removeEventListener(ev,onEvent);el.removeEventListener('error',onError);signal?.removeEventListener('abort',onAbort)}
   function settle(error){clear();error?reject(error):resolve()}
   function onEvent(){try{if(predicate())settle()}catch(e){settle(e)}}
   function onError(){settle(Error('Ошибка декодирования медиа'))}
   function onAbort(){settle(abortError())}
   for(const ev of events)el.addEventListener(ev,onEvent);
   el.addEventListener('error',onError);signal?.addEventListener('abort',onAbort,{once:true});timer=setTimeout(()=>settle(Error('Медиа не декодируется за отведённое время')),timeout);
   onEvent();
  });
 }
 function videoElement(){const v=document.createElement('video');v.playsInline=true;v.preload='auto';v.setAttribute('playsinline','');return v}
 function clearVideo(v){v.pause();v.removeAttribute('src');v.load()}
 function createMediaStore(){
  let serial=0,disposed=false;const records=new Map();
  async function importMedia(file,{signal,restoreId,forceKind}={}){
   check(signal);if(disposed)throw Error('Хранилище закрыто');if(!file||!(file.size>0))throw Error('Файл пуст');
   const url=URL.createObjectURL(file);let img,v,record,decodeContext;
   try{
    if(forceKind==='audio'||file.type.startsWith('audio/')){
     if(file.size>32*1024*1024)throw Error('Аудиофайл больше 32 МБ');
     const Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
     const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
     if(!Offline&&!Audio)throw Error('Декодирование аудио не поддерживается');
     decodeContext=Offline?new Offline(1,1,44100):new Audio();
     const bytes=await file.arrayBuffer();check(signal);
     const buffer=await decodeContext.decodeAudioData(bytes);check(signal);
     const durationMs=Math.floor(buffer.duration*1000);
     if(!Number.isSafeInteger(durationMs)||durationMs<100||durationMs>300000)throw Error('Длительность аудио должна быть от 0,1 с до 5 минут');
     record={kind:'audio',durationMs,width:0,height:0,poster:null,buffer};
    }else if(file.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name||'')){
     img=new Image();img.src=url;await waitFor(img,['load'],()=>img.complete&&img.naturalWidth>0,signal);
     record={kind:'image',durationMs:null,width:img.naturalWidth,height:img.naturalHeight,poster:file,img};
    }else{
     v=videoElement();v.muted=true;v.src=url;v.load();await waitFor(v,['loadedmetadata','loadeddata','canplay'],()=>v.readyState>=2&&v.videoWidth>0,signal);
     const durationMs=Math.floor(v.duration*1000);if(!Number.isSafeInteger(durationMs)||durationMs<100)throw Error('Видео слишком короткое или без конечной длительности');
     let poster=null;try{const canvas=document.createElement('canvas');canvas.width=160;canvas.height=Math.max(1,Math.round(160*v.videoHeight/v.videoWidth));canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);poster=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.7))}catch{}
     record={kind:'video',durationMs,width:v.videoWidth,height:v.videoHeight,poster};
    }
    check(signal);if(disposed)throw abortError();
    const mediaId=restoreId||'media-'+(++serial)+'-'+Math.random().toString(36).slice(2,9);
    if(typeof mediaId!=='string'||!mediaId||records.has(mediaId))throw Error('Повтор ID медиа');
    const item={...record,mediaId,name:file.name,url,file};records.set(mediaId,item);
    const {kind,durationMs,width,height,poster}=item;return {mediaId,name:file.name,kind,durationMs,width,height,poster};
   }catch(e){URL.revokeObjectURL(url);throw e}finally{if(v)clearVideo(v);if(decodeContext?.close)decodeContext.close().catch(()=>{})}
  }
  function remove(id){const m=records.get(id);if(m){URL.revokeObjectURL(m.url);records.delete(id)}}
  function files(ids){return [...new Set(ids)].map(id=>{const r=records.get(id);if(!r)throw Error('Исходник отсутствует: '+id);return {mediaId:id,kind:r.kind,durationMs:r.durationMs,width:r.width,height:r.height,file:r.file}})}
  function detach(){const list=[...records.values()];records.clear();return list}
  async function prepareRestore(entries,{signal}={}){
   check(signal);if(disposed)throw abortError();if(!Array.isArray(entries)||entries.length>116)throw Error('Неверный список исходников');
   const staged=createMediaStore(),metadata=[];let finished=false;
   try{
    for(const e of entries){
     check(signal);if(typeof e?.mediaId!=='string'||!e.mediaId||!e.file||typeof e.file.name!=='string')throw Error('Неверный исходник');
     const decoded=await staged.importMedia(e.file,{signal,restoreId:e.mediaId,forceKind:e.kind==='audio'?'audio':undefined});
     if(decoded.kind!==e.kind||decoded.durationMs!==e.durationMs||decoded.width!==e.width||decoded.height!==e.height)throw Error('Метаданные исходника изменились: '+e.file.name);
     metadata.push(decoded);
    }
    return {metadata,commit(){
     if(finished||disposed||signal?.aborted)throw abortError();
     finished=true;const incoming=staged.detach();
     for(const id of records.keys())remove(id);
     for(const r of incoming)records.set(r.mediaId,r);
    },dispose(){if(!finished){finished=true;staged.dispose()}}};
   }catch(e){staged.dispose();throw e}
  }
  return Object.freeze({importMedia,get:id=>records.get(id),files,prepareRestore,detach,remove,dispose(){disposed=true;for(const id of records.keys())remove(id)}});
 }
 function drawCover(ctx,source,w,h){
  const sw=source.videoWidth||source.naturalWidth,sh=source.videoHeight||source.naturalHeight;if(!sw||!sh)throw Error('Кадр не готов');
  const k=Math.max(w/sw,h/sh);ctx.drawImage(source,(w-sw*k)/2,(h-sh*k)/2,sw*k,sh*k);
 }
 function createRenderer({timelineApi:V,media,audioDestination='speaker'}){
  let canvas=null,ctx=null,ac=null,dest=null,silence=null,silenceGain=null,activeToken=0,playing=false,disposed=false;const slots=[];
  const LOOKAHEAD_MS=800;
  let audioSchedule=null;const extraAudio=[];
  function attach(target){if(!target||!target.getContext)throw Error('Canvas недоступен');canvas=target;ctx=target.getContext('2d',{alpha:false});if(!ctx)throw Error('Canvas 2D недоступен')}
  function mute(slot){if(slot.gain&&ac)slot.gain.gain.setValueAtTime(0,ac.currentTime);slot.v.muted=!slot.gain;slot.v.pause()}
  function cancelWarm(slot){if(slot.warm){slot.warm.controller.abort();slot.warm=null}}
  function stopExtraAudio(){audioSchedule=null;for(const n of extraAudio.splice(0)){try{n.source.stop()}catch{}try{n.source.disconnect();n.gain.disconnect()}catch{}}}
  function syncExtraAudio(layout,timeMs){
   if(!ac||!playing||!V.audioSegments)return;
   if(audioSchedule?.layout===layout&&Math.abs((ac.currentTime-audioSchedule.acStart)*1000+audioSchedule.timeMs-timeMs)<180)return;
   stopExtraAudio();const acStart=ac.currentTime+0.015;audioSchedule={layout,timeMs,acStart};
   for(const seg of V.audioSegments(layout,timeMs)){
    const rec=media.get(seg.mediaId);if(!rec?.buffer)throw Error('Не найден декодированный звук');
    const source=ac.createBufferSource(),gain=ac.createGain();source.buffer=rec.buffer;gain.gain.value=seg.volume;source.connect(gain);gain.connect(dest);
    extraAudio.push({source,gain});source.start(acStart+seg.delayMs/1000,seg.offsetMs/1000,seg.durationMs/1000);
   }
  }
  function stopPlayback(){stopExtraAudio();playing=false;activeToken++;for(const s of slots){cancelWarm(s);mute(s)}}
  function connect(slot){
   if(!ac||slot.gain)return;
   const src=ac.createMediaElementSource(slot.v),gain=ac.createGain();gain.gain.value=0;src.connect(gain);gain.connect(dest);slot.source=src;slot.gain=gain;slot.v.muted=false;
  }
  async function startPlayback(){
   if(disposed)throw Error('Рендер закрыт');const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
   if(!Audio)throw Error('Web Audio не поддерживается');
   if(!ac){
    ac=new Audio();dest=audioDestination==='stream'?ac.createMediaStreamDestination():ac.destination;
    // Keep the stream's audio clock alive during images and all-muted clips.
    if(audioDestination==='stream'){
     silenceGain=ac.createGain();silenceGain.gain.value=0;silenceGain.connect(dest);
     if(typeof ac.createConstantSource==='function'){silence=ac.createConstantSource();silence.offset.value=0}
     else{silence=ac.createBufferSource();silence.buffer=ac.createBuffer(1,128,ac.sampleRate);silence.loop=true}
     silence.connect(silenceGain);silence.start();
    }
    for(const slot of slots)connect(slot)
   }
   if(ac.state!=='running')await ac.resume();if(ac.state!=='running')throw Error('Не удалось запустить аудио');playing=true;
  }
  function assign(layer,used){
   let slot=slots.find(s=>s.clipId===layer.id&&!used.has(s));
   if(!slot)slot=slots.find(s=>!used.has(s)&&!s.reserved);
   if(!slot){if(slots.length>=2)throw Error('Более двух декодеров');const v=videoElement();v.muted=true;slot={v,clipId:null,mediaId:null,gain:null};slots.push(slot);connect(slot)}
   used.add(slot);if(slot.clipId!==layer.id){cancelWarm(slot);slot.warmFailedId=null;slot.clipId=layer.id}return slot;
  }
  async function ready(slot,layer,record,signal,play){
   check(signal);const v=slot.v;
   if(slot.mediaId!==layer.mediaId||slot.url!==record.url){mute(slot);slot.mediaId=layer.mediaId;slot.url=record.url;v.src=record.url;v.load()}
   await waitFor(v,['loadedmetadata','loadeddata','canplay','seeked'],()=>v.readyState>=2&&v.videoWidth>0,signal);
   check(signal);
   const t=Math.min(layer.mediaTimeMs/1000,Math.max(0,v.duration-0.001));
   if(!play||Math.abs(v.currentTime-t)>0.14||v.ended){
    if(Math.abs(v.currentTime-t)>0.005||v.seeking){mute(slot);v.currentTime=t;await waitFor(v,['seeked','loadeddata','canplay','timeupdate'],()=>!v.seeking&&v.readyState>=2&&Math.abs(v.currentTime-t)<0.12,signal)}
   }
   check(signal);return v;
  }
  function awaitAbort(promise,signal){
   check(signal);if(!signal)return promise;
   return new Promise((resolve,reject)=>{
    const cancel=()=>reject(abortError());signal.addEventListener('abort',cancel,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel));
   });
  }
  function warmSlot(slot,item){
   if(slot.warm)return slot.warm.promise;
   const clip=item.clip,record=media.get(clip.mediaId);if(!record)return Promise.reject(Error('Исходник отсутствует: '+clip.mediaId));
   const controller=new AbortController(),job={controller,promise:null};
   slot.warm=job;
   job.promise=ready(slot,{id:clip.id,mediaId:clip.mediaId,mediaTimeMs:clip.inMs},record,controller.signal,false)
    .catch(e=>{if(slot.warm===job&&e?.name!=='AbortError')slot.warmFailedId=clip.id;throw e})
    .finally(()=>{if(slot.warm===job)slot.warm=null});
   return job.promise;
  }
  async function prime(layout,{signal}={}){
   check(signal);
   const first=layout.items.filter(i=>i.clip.kind==='video').slice(0,2),used=new Set();
   for(const s of slots)s.reserved=first.some(i=>i.clip.id===s.clipId);
   const pairs=first.map(item=>({item,slot:assign(item.clip,used)}));
   for(const s of slots)s.reserved=false;
   try{await Promise.all(pairs.map(p=>awaitAbort(warmSlot(p.slot,p.item),signal)))}
   catch(e){for(const p of pairs)cancelWarm(p.slot);throw e}
  }
  function warmUpcoming(layout,timeMs,used){
   // Never evict an active decoder. If both are active there is no free slot;
   // a later frame will retry as soon as the earlier clip exits the overlap.
   const item=layout.items.find(i=>i.clip.kind==='video'&&i.startMs>timeMs&&i.startMs-timeMs<=LOOKAHEAD_MS);
   if(!item)return;
   const existing=slots.find(s=>s.clipId===item.clip.id);
   if(existing&&(existing.warm||(existing.mediaId===item.clip.mediaId&&existing.url===media.get(item.clip.mediaId)?.url)||existing.warmFailedId===item.clip.id))return;
   if(slots.length>=2&&slots.every(s=>used.has(s)))return;
   const slot=assign(item.clip,new Set(used));
   void warmSlot(slot,item).catch(()=>{/* active decode reports actual failure */});
  }
  async function renderFrame(layout,timeMs,{signal,playing:play=false}={}){
   check(signal);if(disposed)throw Error('Рендер закрыт');const token=++activeToken;
   if(!canvas)return;
   const frame=V.sampleLayoutAt(layout,timeMs),used=new Set(),prepared=[];
   // Reserve matching existing decoders before assigning other layers.
   for(const s of slots)s.reserved=frame.layers.some(l=>l.kind==='video'&&l.id===s.clipId);
   for(const layer of frame.layers){
    const record=media.get(layer.mediaId);if(!record)throw Error('Исходник отсутствует: '+layer.mediaId);
    if(layer.kind==='image'){prepared.push({layer,record,source:record.img});continue}
    const slot=assign(layer,used);prepared.push({layer,record,slot});
   }
   for(const s of slots){s.reserved=false;if(!used.has(s))mute(s)}
   await Promise.all(prepared.filter(p=>p.slot).map(async p=>{if(p.slot.warm){try{await awaitAbort(p.slot.warm.promise,signal)}catch(e){check(signal)}}p.source=await ready(p.slot,p.layer,p.record,signal,play)}));
   check(signal);if(token!==activeToken)throw abortError();
   if(play&&playing){
    await Promise.all(prepared.filter(p=>p.slot).map(async p=>{
     const s=p.slot;if(s.gain)s.gain.gain.setValueAtTime(p.layer.gain,ac.currentTime);
     if(s.v.paused)await s.v.play();
    }));
   }else for(const p of prepared)if(p.slot)mute(p.slot);
   check(signal);if(token!==activeToken)throw abortError();
   if(play&&playing)syncExtraAudio(layout,timeMs);else stopExtraAudio();
   const w=canvas.width,h=canvas.height;ctx.globalAlpha=1;ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
   for(const p of prepared){ctx.save();try{ctx.globalAlpha=p.layer.opacity;ctx.translate(p.layer.translateX*w,0);drawCover(ctx,p.source,w,h)}finally{ctx.restore()}}
   if(play&&playing)warmUpcoming(layout,timeMs,used);
  }
  function dispose(){if(disposed)return;disposed=true;stopPlayback();for(const s of slots){clearVideo(s.v);s.source?.disconnect();s.gain?.disconnect()}slots.length=0;if(silence){try{silence.stop()}catch{}silence.disconnect()}silenceGain?.disconnect();ac?.close().catch(()=>{});canvas=null;ctx=null}
  return Object.freeze({attach,renderFrame,prime,startPlayback,stopPlayback,getAudioStream:()=>audioDestination==='stream'?dest?.stream:null,dispose});
 }
 return Object.freeze({createMediaStore,createRenderer,abortError});
});
