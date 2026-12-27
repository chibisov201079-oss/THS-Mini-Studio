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
  async function importMedia(file,{signal}={}){
   check(signal);if(disposed)throw Error('Хранилище закрыто');if(!file||!(file.size>0))throw Error('Файл пуст');
   const url=URL.createObjectURL(file);let img,v,record;
   try{
    if(file.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name||'')){
     img=new Image();img.src=url;await waitFor(img,['load'],()=>img.complete&&img.naturalWidth>0,signal);
     record={kind:'image',durationMs:null,width:img.naturalWidth,height:img.naturalHeight,poster:file,img};
    }else{
     v=videoElement();v.muted=true;v.src=url;v.load();await waitFor(v,['loadedmetadata','loadeddata','canplay'],()=>v.readyState>=2&&v.videoWidth>0,signal);
     const durationMs=Math.floor(v.duration*1000);if(!Number.isSafeInteger(durationMs)||durationMs<100)throw Error('Видео слишком короткое или без конечной длительности');
     let poster=null;try{const canvas=document.createElement('canvas');canvas.width=160;canvas.height=Math.max(1,Math.round(160*v.videoHeight/v.videoWidth));canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);poster=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.7))}catch{}
     record={kind:'video',durationMs,width:v.videoWidth,height:v.videoHeight,poster};
    }
    check(signal);if(disposed)throw abortError();
    const mediaId='media-'+(++serial)+'-'+Math.random().toString(36).slice(2,9);
    const item={...record,mediaId,name:file.name,url,file};records.set(mediaId,item);
    const {kind,durationMs,width,height,poster}=item;return {mediaId,name:file.name,kind,durationMs,width,height,poster};
   }catch(e){URL.revokeObjectURL(url);throw e}finally{if(v)clearVideo(v)}
  }
  function remove(id){const m=records.get(id);if(m){URL.revokeObjectURL(m.url);records.delete(id)}}
  return Object.freeze({importMedia,get:id=>records.get(id),remove,dispose(){disposed=true;for(const id of records.keys())remove(id)}});
 }
 function drawCover(ctx,source,w,h){
  const sw=source.videoWidth||source.naturalWidth,sh=source.videoHeight||source.naturalHeight;if(!sw||!sh)throw Error('Кадр не готов');
  const k=Math.max(w/sw,h/sh);ctx.drawImage(source,(w-sw*k)/2,(h-sh*k)/2,sw*k,sh*k);
 }
 function createRenderer({timelineApi:V,media,audioDestination='speaker'}){
  let canvas=null,ctx=null,ac=null,dest=null,activeToken=0,playing=false,disposed=false;const slots=[];
  function attach(target){if(!target||!target.getContext)throw Error('Canvas недоступен');canvas=target;ctx=target.getContext('2d',{alpha:false});if(!ctx)throw Error('Canvas 2D недоступен')}
  function mute(slot){if(slot.gain&&ac)slot.gain.gain.setValueAtTime(0,ac.currentTime);slot.v.muted=!slot.gain;slot.v.pause()}
  function stopPlayback(){playing=false;activeToken++;for(const s of slots)mute(s)}
  function connect(slot){
   if(!ac||slot.gain)return;
   const src=ac.createMediaElementSource(slot.v),gain=ac.createGain();gain.gain.value=0;src.connect(gain);gain.connect(dest);slot.source=src;slot.gain=gain;slot.v.muted=false;
  }
  async function startPlayback(){
   if(disposed)throw Error('Рендер закрыт');const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
   if(!Audio)throw Error('Web Audio не поддерживается');
   if(!ac){ac=new Audio();dest=audioDestination==='stream'?ac.createMediaStreamDestination():ac.destination;for(const slot of slots)connect(slot)}
   if(ac.state!=='running')await ac.resume();if(ac.state!=='running')throw Error('Не удалось запустить аудио');playing=true;
  }
  function assign(layer,used){
   let slot=slots.find(s=>s.clipId===layer.id&&!used.has(s));
   if(!slot)slot=slots.find(s=>!used.has(s)&&!s.reserved);
   if(!slot){if(slots.length>=2)throw Error('Более двух декодеров');const v=videoElement();v.muted=true;slot={v,clipId:null,mediaId:null,gain:null};slots.push(slot);connect(slot)}
   used.add(slot);slot.clipId=layer.id;return slot;
  }
  async function ready(slot,layer,record,signal,play){
   const v=slot.v;
   if(slot.mediaId!==layer.mediaId){mute(slot);slot.mediaId=layer.mediaId;v.src=record.url;v.load()}
   await waitFor(v,['loadedmetadata','loadeddata','canplay','seeked'],()=>v.readyState>=2&&v.videoWidth>0,signal);
   const t=Math.min(layer.mediaTimeMs/1000,Math.max(0,v.duration-0.001));
   if(!play||Math.abs(v.currentTime-t)>0.14||v.ended){
    if(Math.abs(v.currentTime-t)>0.005||v.seeking){mute(slot);v.currentTime=t;await waitFor(v,['seeked','loadeddata','canplay','timeupdate'],()=>!v.seeking&&v.readyState>=2&&Math.abs(v.currentTime-t)<0.12,signal)}
   }
   check(signal);return v;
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
   await Promise.all(prepared.filter(p=>p.slot).map(async p=>{p.source=await ready(p.slot,p.layer,p.record,signal,play)}));
   check(signal);if(token!==activeToken)throw abortError();
   if(play&&playing){
    await Promise.all(prepared.filter(p=>p.slot).map(async p=>{
     const s=p.slot;if(s.gain)s.gain.gain.setValueAtTime(p.layer.gain,ac.currentTime);
     if(s.v.paused)await s.v.play();
    }));
   }else for(const p of prepared)if(p.slot)mute(p.slot);
   check(signal);if(token!==activeToken)throw abortError();
   const w=canvas.width,h=canvas.height;ctx.globalAlpha=1;ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
   for(const p of prepared){ctx.save();try{ctx.globalAlpha=p.layer.opacity;ctx.translate(p.layer.translateX*w,0);drawCover(ctx,p.source,w,h)}finally{ctx.restore()}}
  }
  function dispose(){if(disposed)return;disposed=true;stopPlayback();for(const s of slots){clearVideo(s.v);s.source?.disconnect();s.gain?.disconnect()}slots.length=0;ac?.close().catch(()=>{});canvas=null;ctx=null}
  return Object.freeze({attach,renderFrame,startPlayback,stopPlayback,getAudioStream:()=>audioDestination==='stream'?dest?.stream:null,dispose});
 }
 return Object.freeze({createMediaStore,createRenderer,abortError});
});
