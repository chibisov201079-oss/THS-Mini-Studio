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
    const item={...record,mediaId,name:file.name,url,file};records.set(mediaId,item);peakCache.clear();
    const {kind,durationMs,width,height,poster}=item;return {mediaId,name:file.name,kind,durationMs,width,height,poster};
   }catch(e){URL.revokeObjectURL(url);throw e}finally{if(v)clearVideo(v);if(decodeContext?.close)decodeContext.close().catch(()=>{})}
  }
  function remove(id){const m=records.get(id);if(m){URL.revokeObjectURL(m.url);records.delete(id)}}
  function files(ids){return [...new Set(ids)].map(id=>{const r=records.get(id);if(!r)throw Error('Исходник отсутствует: '+id);return {mediaId:id,kind:r.kind,durationMs:r.durationMs,width:r.width,height:r.height,file:r.file}})}
  function detach(){const list=[...records.values()];records.clear();peakCache.clear();return list}
  async function prepareRestore(entries,{signal}={}){
   check(signal);if(disposed)throw abortError();if(!Array.isArray(entries)||entries.length>128)throw Error('Неверный список исходников');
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
     finished=true;const incoming=staged.detach();peakCache.clear();
     for(const id of records.keys())remove(id);
     for(const r of incoming)records.set(r.mediaId,r);
    },dispose(){if(!finished){finished=true;staged.dispose()}}};
   }catch(e){staged.dispose();throw e}
  }
  const peakCache=new Map();
  function waveformPeaks(id,bars=32){
   if(!Number.isSafeInteger(bars)||bars<1||bars>128)return null;const key=id+':'+bars;if(peakCache.has(key))return peakCache.get(key);
   const buf=records.get(id)?.buffer;if(!buf||!buf.getChannelData)return null;
   const ch=buf.getChannelData(0),step=Math.max(1,Math.floor(ch.length/bars)),peaks=[];
   let max=0.001;for(let i=0;i<bars;i++){let p=0,s=i*step,e=Math.min(ch.length,s+step);for(let j=s;j<e;j+=Math.max(1,Math.floor((e-s)/24))){const a=Math.abs(ch[j]);if(a>p)p=a}peaks.push(p);if(p>max)max=p}
   const norm=peaks.map(p=>+(Math.max(.08,p/max)).toFixed(3));peakCache.set(key,norm);return norm;
  }
  // Analysis only on request, maximum 120 seconds, no network or audio export.
  // The library expects 44.1 kHz mono PCM; linearly resample from decoded data.
  async function beatGrid(id,inMs,outMs){
   const b=records.get(id)?.buffer;if(!b||typeof Worker==='undefined')throw Error('Анализ музыки недоступен в этом браузере');
   const end=Math.min(outMs,inMs+120000,Math.floor(b.duration*1000));
   if(!Number.isSafeInteger(inMs)||!Number.isSafeInteger(outMs)||inMs<0||end-inMs<3000)throw Error('Выберите минимум 3 секунды музыки');
   const len=Math.floor((end-inMs)*44.1),pcm=new Float32Array(len),rate=b.sampleRate,channels=Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i));
   for(let i=0;i<len;i++){const pos=inMs*rate/1000+i*rate/44100,j=Math.floor(pos),u=pos-j;let v=0;for(const c of channels)v+=(c[j]||0)*(1-u)+(c[j+1]||0)*u;pcm[i]=v/channels.length}
   return new Promise((resolve,reject)=>{const w=new Worker('./studio-beat-worker.js?v=1.4');let timer;
    const finish=(err,result)=>{clearTimeout(timer);w.terminate();err?reject(Error(err)):resolve({...result,analysedMs:end-inMs})};
    w.onmessage=e=>e.data.error?finish(e.data.error):finish(null,e.data);w.onerror=e=>finish(e.message||'Ошибка анализа ритма');
    timer=setTimeout(()=>finish('Анализ музыки занял слишком много времени'),45000);
    w.postMessage({pcm:pcm.buffer},[pcm.buffer]);});
  }
  return Object.freeze({importMedia,get:id=>records.get(id),waveformPeaks,beatGrid,files,prepareRestore,detach,remove(id){peakCache.clear();return remove(id)},dispose(){disposed=true;peakCache.clear();for(const id of records.keys())remove(id)}});
 }
 function applyMotion(ctx,m,w,h,cx=w/2,cy=h/2){
  if(!m)return;
  ctx.globalAlpha*=m.opacity;
  ctx.translate(cx+m.x*w,cy+m.y*h);ctx.rotate(m.rotation*Math.PI/180);ctx.scale(m.scale,m.scale);ctx.translate(-cx,-cy);
 }
 function transitionTransform(ctx,l,w,h){
  if(l.translateY)ctx.translate(0,l.translateY*h);
  if(l.scaleX!==undefined||l.scaleY!==undefined||l.skewY){
   ctx.translate(w/2,h/2);if(l.skewY)ctx.transform(1,l.skewY,0,1,0,0);ctx.scale(l.scaleX??1,l.scaleY??1);ctx.translate(-w/2,-h/2);
  }
 }
 function drawVisual(V,ctx,source,w,h,layer){
  const sw=source.videoWidth||source.naturalWidth||source.width,sh=source.videoHeight||source.naturalHeight||source.height;if(!sw||!sh)throw Error('Кадр не готов');
  const r=V.visualRect(sw,sh,w,h,layer.visual,layer.visualProgress);
  // Clip each layer to its own frame so large cover images cannot leak across slide transitions.
  if(ctx.beginPath&&ctx.rect&&ctx.clip){ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip()}
  if(layer.visual?.background==='cinematic'&&layer.visual?.fit==='contain'){
   const grad=ctx.createLinearGradient(0,0,w,h);grad.addColorStop(0,'#1e292e');grad.addColorStop(.48,'#0b1117');grad.addColorStop(1,'#241e18');ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
  }else if(layer.visual?.fit==='contain'){
   const x0=Math.max(0,Math.min(w,r.x)),x1=Math.max(0,Math.min(w,r.x+r.width)),y0=Math.max(0,Math.min(h,r.y)),y1=Math.max(0,Math.min(h,r.y+r.height));
   ctx.fillStyle='#000';if(y0>0)ctx.fillRect(0,0,w,y0);if(y1<h)ctx.fillRect(0,y1,w,h-y1);
   if(x0>0&&y1>y0)ctx.fillRect(0,y0,x0,y1-y0);if(x1<w&&y1>y0)ctx.fillRect(x1,y0,w-x1,y1-y0);
  }
  const presets={warm:'sepia(.22) saturate(1.18)',cool:'hue-rotate(12deg) saturate(.92)',mono:'grayscale(1)',vivid:'contrast(1.16) saturate(1.25)'};
  if(layer.visual?.filter&&layer.visual.filter!=='none'){if(typeof ctx.filter!=='string')throw Error('Цветокоррекция не поддерживается этим браузером');ctx.filter=presets[layer.visual.filter]||'none'}
  if(layer.visual?.keyframes)applyMotion(ctx,V.motionAt(layer.visual.keyframes,layer.visualProgress),w,h);
  ctx.drawImage(source,r.x,r.y,r.width,r.height);
 }
 // Same layer composition for project preview, export, and transition thumbnails.
 function drawFrameLayer(V,ctx,source,w,h,layer){
  ctx.save();try{ctx.globalAlpha=layer.opacity;ctx.translate(layer.translateX*w,0);transitionTransform(ctx,layer,w,h);drawVisual(V,ctx,source,w,h,layer)}finally{ctx.restore()}
 }
 function wrapTitle(ctx,text,maxWidth){
  const lines=[];for(const para of text.split('\n')){
   const words=para.split(/\s+/).filter(Boolean);let line='';
   for(const word of words){let rest=word;while(ctx.measureText(rest).width>maxWidth){
    if(line){lines.push(line);line=''}const ch=Array.from(rest);let n=1;while(n<ch.length&&ctx.measureText(ch.slice(0,n+1).join('')).width<=maxWidth)n++;
    lines.push(ch.slice(0,n).join(''));rest=ch.slice(n).join('');
   }const joined=line?line+' '+rest:rest;if(ctx.measureText(joined).width>maxWidth&&line){lines.push(line);line=rest}else line=joined}
   lines.push(line);
  }return lines;
 }
 // Native Canvas paths: the same deterministic composition for preview and export.
 function drawMarks(ctx,marks,w,h){
  const colors={gold:'#f5ce72',white:'#ffffff',green:'#3ee3ab',red:'#ff6577'};
  for(const m of marks){if(m.alpha<=0)continue;const x=m.x*w,y=m.y*h,base=Math.min(w,h),r=m.size*base,alpha=m.opacity*m.alpha;
   ctx.save();try{
    ctx.globalAlpha=alpha;ctx.strokeStyle=colors[m.color];ctx.fillStyle=colors[m.color];ctx.lineWidth=Math.max(2,base*.005);ctx.lineJoin='round';ctx.lineCap='round';
    if(m.kind==='spotlight'){
     ctx.fillStyle='#080b11';ctx.beginPath();ctx.rect(0,0,w,h);ctx.arc(x,y,r,0,Math.PI*2,true);ctx.fill('evenodd');
     ctx.strokeStyle=colors[m.color];ctx.globalAlpha=m.alpha*.9;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();
    }else if(m.kind==='frame'){
     ctx.strokeRect(x-r,y-r*.62,r*2,r*1.24);
    }else{
     const len=r*m.pulse,dx=(x/w>.75?-1:1),dy=(y/h>.75?-1:1);
     ctx.globalAlpha=alpha;ctx.shadowColor=colors[m.color];ctx.shadowBlur=Math.max(3,base*.018);
     ctx.beginPath();ctx.arc(x,y,Math.max(3,base*.008),0,Math.PI*2);ctx.fill();
     // Arrow tip is the chosen target. The glowing tail pulses toward it.
     const tx=x+dx*len,ty=y+dy*len*.75,ax=tx-x,ay=ty-y,mag=Math.hypot(ax,ay),ux=ax/mag,uy=ay/mag,head=Math.max(8,base*.022);
     ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(x+ux*head*.5,y+uy*head*.5);ctx.stroke();
     ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+ux*head-uy*head*.55,y+uy*head+ux*head*.55);ctx.lineTo(x+ux*head+uy*head*.55,y+uy*head-ux*head*.55);ctx.closePath();ctx.fill();
    }
   }finally{ctx.restore()}
  }
 }
 function drawTitle(ctx,title,w,h,cache){
  if(title.alpha<=0)return;
  const base=Math.min(w,h),ratio={compact:.024,small:.032,medium:.044,large:.062}[title.size]||.044,maxWidth=w*.88;
  let font=Math.max(12,Math.round(base*ratio)),lines,lineH;
  const setFont=()=>{ctx.font='700 '+font+'px system-ui, sans-serif';lineH=font*1.22;lines=wrapTitle(ctx,title.text,maxWidth)};
  ctx.save();
  try{
   const key=JSON.stringify([title.id,title.text,title.size,title.style,w,h]);let metrics=cache.get(key);
   if(!metrics){setFont();while((lines.length>6||lines.length*lineH>h*.34)&&font>Math.max(10,base*.027)){font--;setFont()}
    if(lines.length>6){lines=lines.slice(0,6);let tail=lines[5];while(tail&&ctx.measureText(tail+'…').width>maxWidth)tail=tail.slice(0,-1);lines[5]=tail+'…'}
    const pad=font*(title.size==='compact'||title.style==='subtitle'?.34:.40),boxW=Math.min(w*.94,Math.max(...lines.map(l=>ctx.measureText(l).width),font)+pad*2),boxH=lines.length*lineH+pad*2;
    metrics={font,lines,lineH,pad,boxW,boxH};if(cache.size>=60)cache.delete(cache.keys().next().value);cache.set(key,metrics)
   }
   ({font,lines,lineH}=metrics);ctx.font='700 '+font+'px system-ui, sans-serif';const {pad,boxW,boxH}=metrics;
   const bottomAnchor=(title.style==='subtitle'||title.size==='compact')?.80:.83;
   let center=title.position==='top'?h*.10+boxH/2:title.position==='center'?h/2:h*bottomAnchor-boxH/2;
   center=Math.max(boxH/2,Math.min(h-boxH/2,center));const left=(w-boxW)/2,top=center-boxH/2;
   const radius=Math.min(boxH/2,Math.max(6,font*.42));
   const traceRounded=()=>{if(typeof ctx.roundRect==='function'){ctx.beginPath();ctx.roundRect(left,top,boxW,boxH,radius);return}ctx.beginPath();ctx.moveTo(left+radius,top);ctx.lineTo(left+boxW-radius,top);ctx.quadraticCurveTo(left+boxW,top,left+boxW,top+radius);ctx.lineTo(left+boxW,top+boxH-radius);ctx.quadraticCurveTo(left+boxW,top+boxH,left+boxW-radius,top+boxH);ctx.lineTo(left+radius,top+boxH);ctx.quadraticCurveTo(left,top+boxH,left,top+boxH-radius);ctx.lineTo(left,top+radius);ctx.quadraticCurveTo(left,top,left+radius,top);ctx.closePath()};
   ctx.globalAlpha=title.alpha;
   ctx.fillStyle=title.style==='ths'?'rgba(13,18,26,.88)':title.style==='subtitle'?'rgba(9,11,14,.78)':'rgba(9,11,14,.48)';
   traceRounded();ctx.fill();
   if(title.style==='ths'){ctx.strokeStyle='#d4af6a';ctx.lineWidth=Math.max(1.2,base*.0028);traceRounded();ctx.stroke()}
   else if(title.style==='subtitle'){ctx.strokeStyle='rgba(241,212,151,.26)';ctx.lineWidth=Math.max(1,base*.0016);traceRounded();ctx.stroke()}
   ctx.fillStyle=title.style==='ths'?'#f5dfa7':'#ffffff';ctx.textAlign='center';ctx.textBaseline='middle';
   for(let i=0;i<lines.length;i++)ctx.fillText(lines[i],w/2,top+pad+(i+.5)*lineH,maxWidth);
  }finally{ctx.restore()}
 }
 function createRenderer({timelineApi:V,media,audioDestination='speaker'}){
  let canvas=null,ctx=null,ac=null,dest=null,silence=null,silenceGain=null,activeToken=0,playing=false,disposed=false;const slots=[];
  const LOOKAHEAD_MS=800;const titleCache=new Map();let overlaySlot=null,showSafeArea=false;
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
    const when=acStart+seg.delayMs/1000;
    if(seg.gainPoints?.length){gain.gain.setValueAtTime(seg.gainPoints[0].value,when);for(const pt of seg.gainPoints.slice(1))gain.gain.linearRampToValueAtTime(pt.value,when+pt.delayMs/1000)}
    extraAudio.push({source,gain});source.start(when,seg.offsetMs/1000,seg.durationMs/1000);
   }
  }
  function stopPlayback(){stopExtraAudio();playing=false;activeToken++;for(const s of slots){cancelWarm(s);mute(s)}if(overlaySlot){cancelWarm(overlaySlot);mute(overlaySlot)}}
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
   if(v.playbackRate!==(layer.playbackRate||1))v.playbackRate=layer.playbackRate||1;
   if(slot.mediaId!==layer.mediaId||slot.url!==record.url){mute(slot);slot.mediaId=layer.mediaId;slot.url=record.url;v.src=record.url;v.load()}
   await waitFor(v,['loadedmetadata','loadeddata','canplay','seeked'],()=>v.readyState>=2&&v.videoWidth>0,signal);
   check(signal);if(v.playbackRate!==(layer.playbackRate||1))v.playbackRate=layer.playbackRate||1;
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
  function assignOverlay(c){
   if(!overlaySlot){const v=videoElement();v.muted=true;overlaySlot={v,clipId:null,mediaId:null,gain:null}}
   if(overlaySlot.clipId!==c.id){cancelWarm(overlaySlot);overlaySlot.clipId=c.id;overlaySlot.warmFailedId=null}
   return overlaySlot;
  }
  async function prime(layout,{signal}={}){
   check(signal);
   const first=layout.items.filter(i=>i.clip.kind==='video').slice(0,2),used=new Set();
   for(const s of slots)s.reserved=first.some(i=>i.clip.id===s.clipId);
   const pairs=first.map(item=>({item,slot:assign(item.clip,used)}));
   const pip=(layout.overlayClips||[]).find(c=>c.kind==='video');if(pip)pairs.push({item:{clip:pip},slot:assignOverlay(pip)});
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
   const frame=V.sampleLayoutAt(layout,timeMs),used=new Set(),prepared=[],overlays=V.overlaySamples?.(layout,timeMs)||[],overlayFrames=[];
   // Reserve matching existing decoders before assigning other layers.
   for(const s of slots)s.reserved=frame.layers.some(l=>l.kind==='video'&&l.id===s.clipId);
   for(const layer of frame.layers){
    const record=media.get(layer.mediaId);if(!record)throw Error('Исходник отсутствует: '+layer.mediaId);
    if(layer.kind==='image'){prepared.push({layer,record,source:record.img});continue}
    const slot=assign(layer,used);prepared.push({layer,record,slot});
   }
   for(const s of slots){s.reserved=false;if(!used.has(s))mute(s)}
   for(const c of overlays){const rec=media.get(c.mediaId);if(!rec)throw Error('Исходник наложения отсутствует');if(c.kind==='image')overlayFrames.push({c,source:rec.img});else overlayFrames.push({c,rec,slot:assignOverlay(c)})}
   if(overlaySlot&&!overlayFrames.some(p=>p.slot))mute(overlaySlot);
   await Promise.all(prepared.filter(p=>p.slot).map(async p=>{if(p.slot.warm){try{await awaitAbort(p.slot.warm.promise,signal)}catch(e){check(signal)}}p.source=await ready(p.slot,p.layer,p.record,signal,play)}));
   await Promise.all(overlayFrames.filter(p=>p.slot).map(async p=>{if(p.slot.warm){try{await awaitAbort(p.slot.warm.promise,signal)}catch(e){check(signal)}}p.source=await ready(p.slot,p.c,p.rec,signal,play)}));
   check(signal);if(token!==activeToken)throw abortError();
   if(play&&playing){
    await Promise.all(prepared.filter(p=>p.slot).map(async p=>{
     const s=p.slot;if(s.gain)s.gain.gain.setValueAtTime(p.layer.gain,ac.currentTime);
     if(s.v.paused)await s.v.play();
    }));
    for(const p of overlayFrames)if(p.slot){p.slot.v.muted=true;if(p.slot.v.paused)await p.slot.v.play()}
   }else {for(const p of prepared)if(p.slot)mute(p.slot);for(const p of overlayFrames)if(p.slot)mute(p.slot)}
   check(signal);if(token!==activeToken)throw abortError();
   if(play&&playing)syncExtraAudio(layout,timeMs);else stopExtraAudio();
   const w=canvas.width,h=canvas.height;ctx.globalAlpha=1;ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
   for(const p of prepared)drawFrameLayer(V,ctx,p.source,w,h,p.layer);
   for(const p of overlayFrames){const sw=p.source.videoWidth||p.source.naturalWidth,sh=p.source.videoHeight||p.source.naturalHeight;if(!sw||!sh)throw Error('Кадр наложения не готов');const rect=V.overlayRect(sw,sh,w,h,p.c);ctx.save();try{ctx.globalAlpha=p.c.opacity*(p.c.alpha??1);if(p.c.motion)applyMotion(ctx,p.c.motion,w,h,rect.x+rect.width/2,rect.y+rect.height/2);ctx.drawImage(p.source,rect.x,rect.y,rect.width,rect.height);if(p.c.role==='pip'){ctx.strokeStyle='#d4af6a';ctx.lineWidth=Math.max(1,Math.min(w,h)*.002);ctx.strokeRect?.(rect.x,rect.y,rect.width,rect.height)}}finally{ctx.restore()}}
   if(V.markSamples)drawMarks(ctx,V.markSamples(layout,timeMs),w,h);
   if(V.titleSamples)for(const title of V.titleSamples(layout,timeMs))drawTitle(ctx,title,w,h,titleCache);
   if(showSafeArea&&audioDestination!=='stream'){
    ctx.save();ctx.strokeStyle='rgba(241,212,151,.55)';ctx.fillStyle='rgba(9,11,14,.28)';ctx.lineWidth=Math.max(1,Math.min(w,h)*.002);
    const botH=h*.14,topH=h*.09,rightW=w*.15;
    ctx.fillRect(0,0,w,topH);ctx.fillRect(0,h-botH,w,botH);ctx.fillRect(w-rightW,h*.36,rightW,h-h*.36-botH);
    ctx.setLineDash([6,5]);ctx.strokeRect(1,topH,w-rightW-1,h-topH-botH);
    ctx.restore();
   }
   if(play&&playing){warmUpcoming(layout,timeMs,used);
    if(!overlayFrames.some(p=>p.slot)){const upcoming=(layout.overlayClips||[]).find(c=>c.kind==='video'&&c.startMs>timeMs&&c.startMs-timeMs<=LOOKAHEAD_MS);if(upcoming&&overlaySlot?.clipId!==upcoming.id){const s=assignOverlay(upcoming);void warmSlot(s,{clip:upcoming}).catch(()=>{})}}
   }
  }
  function dispose(){if(disposed)return;disposed=true;stopPlayback();for(const s of slots){clearVideo(s.v);s.source?.disconnect();s.gain?.disconnect()}slots.length=0;if(overlaySlot){clearVideo(overlaySlot.v);overlaySlot=null}titleCache.clear();if(silence){try{silence.stop()}catch{}silence.disconnect()}silenceGain?.disconnect();ac?.close().catch(()=>{});canvas=null;ctx=null}
  return Object.freeze({attach,renderFrame,prime,startPlayback,stopPlayback,setSafeArea(v){showSafeArea=Boolean(v)},getAudioStream:()=>audioDestination==='stream'?dest?.stream:null,dispose});
 }
 return Object.freeze({createMediaStore,createRenderer,drawMarks,drawFrameLayer,abortError});
});
