/* THS Mini Studio v0.6 — non-destructive video timeline kernel.
 * Pure functions, integer milliseconds, no DOM, files, or network.
 * The UI/renderer must verify source duration and media IDs before use. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.ThsVideoTimeline=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const TYPES=Object.freeze(['cut','dissolve','dip-black','slide-left','slide-up','flip-x','flip-y','fold','zoom-punch']);
 const LIMITS=Object.freeze({MIN_CLIP_MS:100,MAX_CLIPS:100,MAX_TRANSITION_MS:2000,DEFAULT_TRANSITION_MS:400,MAX_IMAGE_CLIP_MS:600000,MAX_AUDIO_CLIPS:16,MAX_AUDIO_SOURCE_MS:300000,MAX_TITLES:30,MAX_TITLE_CHARS:240,MAX_OVERLAYS:12,MAX_MARKS:24,MAX_KEYFRAMES:8});
 const {MIN_CLIP_MS:MIN,MAX_CLIPS,MAX_TRANSITION_MS:MAX_TRANSITION,DEFAULT_TRANSITION_MS,MAX_IMAGE_CLIP_MS}=LIMITS;
 const assert=(condition,message)=>{if(!condition)throw Error(message)};
 const integer=(x)=>Number.isSafeInteger(x);
 const VISUAL_MOTIONS=Object.freeze(['none','zoom-in','zoom-out','pan-left','pan-right','pan-up','pan-down']);
 const VISUAL_FITS=Object.freeze(['cover','contain']);
 const SPEEDS=Object.freeze([.5,.75,1,1.25,1.5,2]);
 const FILTERS=Object.freeze(['none','warm','cool','mono','vivid']);
 const OVERLAY_ANCHORS=Object.freeze(['top-left','top-right','bottom-left','bottom-right','center']);
 // Keyframes use a relative clip position; no frame-rate or playback-clock dependence.
 const IDENTITY=Object.freeze({x:0,y:0,scale:1,rotation:0,opacity:1});
 const EASINGS=Object.freeze(['linear','smooth','ease-out','ease-in']);
 function normalizeKeyframes(frames){
  if(frames==null)return undefined;
  assert(Array.isArray(frames)&&frames.length>=2&&frames.length<=LIMITS.MAX_KEYFRAMES,'Нужно от 2 до 8 ключевых кадров');
  const out=frames.map((f,i)=>{
   assert(f&&typeof f==='object','Неверный ключевой кадр');
   const at=f.at, x=f.x??0,y=f.y??0,scale=f.scale??1,rotation=f.rotation??0,opacity=f.opacity??1,easing=f.easing??'smooth';
   assert(Number.isFinite(at)&&at>=0&&at<=1&&(!i||at>frames[i-1].at)&&[x,y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1)&&Number.isFinite(scale)&&scale>=.1&&scale<=3&&Number.isFinite(rotation)&&Math.abs(rotation)<=360&&Number.isFinite(opacity)&&opacity>=0&&opacity<=1&&EASINGS.includes(easing),'Неверные параметры ключевого кадра');
   return Object.freeze({at,x,y,scale,rotation,opacity,easing});
  });
  assert(out[0].at===0&&out.at(-1).at===1,'Первый ключевой кадр — 0%, последний — 100%');
  return Object.freeze(out);
 }
 function motionAt(frames,p){
  if(!frames?.length)return IDENTITY;
  p=Math.max(0,Math.min(1,p));
  if(p<=frames[0].at)return frames[0];
  const j=frames.findIndex(f=>f.at>=p);if(j<0)return frames.at(-1);
  const a=frames[j-1],b=frames[j],u=(p-a.at)/(b.at-a.at);
  const q=b.easing==='linear'?u:b.easing==='ease-in'?u*u:b.easing==='ease-out'?1-(1-u)*(1-u):u*u*(3-2*u);
  return Object.fromEntries(['x','y','scale','rotation','opacity'].map(k=>[k,a[k]+(b[k]-a[k])*q]));
 }
 function normalizeVisual(v){if(v==null)return null;const fit=v.fit??'cover',motion=v.motion??'none';assert(VISUAL_FITS.includes(fit)&&VISUAL_MOTIONS.includes(motion),'Неверный эффект кадра');const filter=v.filter??'none';assert(FILTERS.includes(filter),'Неверный цветовой эффект');const keyframes=normalizeKeyframes(v.keyframes),background=v.background??'black';assert(['black','cinematic'].includes(background),'Неверный фон кадра');return {fit,motion,...(filter==='none'?{}:{filter}),...(background==='black'?{}:{background}),...(keyframes?{keyframes}:{})}}
 function normalizeTitle(c){
  assert(c&&typeof c.id==='string'&&c.id.length>0&&typeof c.text==='string'&&c.text.trim()&&c.text.length<=LIMITS.MAX_TITLE_CHARS,'Введите текст титра (до 240 символов)');
  assert(integer(c.startMs)&&integer(c.endMs)&&c.startMs>=0&&c.endMs-c.startMs>=MIN&&c.endMs<=86400000,'Неверное время титра');
  const position=c.position??'bottom',style=c.style??'ths',size=c.size??'medium',fade=c.fade!==false;
  assert(['top','center','bottom'].includes(position)&&['ths','white','subtitle'].includes(style)&&['compact','small','medium','large'].includes(size),'Неверное оформление титра');
  return {id:c.id,text:c.text,startMs:c.startMs,endMs:c.endMs,position,style,size,fade};
 }
 function normalizeClip(c){
  assert(c&&typeof c==='object','Неверный клип');
  assert(typeof c.id==='string'&&c.id.length>0,'Нет ID клипа');
  assert(typeof c.mediaId==='string'&&c.mediaId.length>0,'Нет исходного видео');
  const kind=c.kind??'video';
  assert(kind==='video'||kind==='image','Неизвестный тип клипа');
  const {inMs,outMs}=c, sourceDurationMs=kind==='image'?null:c.sourceDurationMs;
  assert(integer(inMs)&&integer(outMs)&&inMs>=0&&outMs-inMs>=MIN,'Некорректный диапазон клипа');
  if(kind==='video')assert(integer(sourceDurationMs)&&sourceDurationMs>=MIN&&outMs<=sourceDurationMs,'Выход за длину исходного видео');
  else assert(outMs-inMs<=MAX_IMAGE_CLIP_MS,'Слишком длительная сцена с фото');
  const t=c.transition??{type:'cut',durationMs:0};
  assert(TYPES.includes(t.type)&&integer(t.durationMs)&&t.durationMs>=0&&t.durationMs<=MAX_TRANSITION,'Некорректный переход');
  const volume=c.volume??(kind==='image'?0:1);
  assert(typeof volume==='number'&&Number.isFinite(volume)&&volume>=0&&volume<=1,'Некорректная громкость');
  const visual=normalizeVisual(c.visual),speed=kind==='image'?1:(c.speed??1);
  assert(SPEEDS.includes(speed)&&Math.round((outMs-inMs)/speed)>=MIN,'Слишком короткий клип или неподдерживаемая скорость');
  return {id:c.id,mediaId:c.mediaId,kind,sourceDurationMs,inMs,outMs,transition:{type:t.type,durationMs:t.type==='cut'?0:t.durationMs},volume:kind==='image'?0:volume,muted:kind==='image'||c.muted===true,...(visual?{visual}:{}),...(speed!==1?{speed}:{})};
 }
 function normalizeAudioClip(c){
  assert(c&&typeof c.id==='string'&&c.id.length>0&&typeof c.mediaId==='string'&&c.mediaId.length>0,'Неверная аудиодорожка');
  const {startMs,inMs,outMs,sourceDurationMs}=c,volume=c.volume??1;
  assert(integer(startMs)&&startMs>=0&&startMs<=86400000,'Неверное начало звуковой дорожки');
  assert(integer(sourceDurationMs)&&sourceDurationMs>=MIN&&sourceDurationMs<=LIMITS.MAX_AUDIO_SOURCE_MS&&integer(inMs)&&integer(outMs)&&inMs>=0&&outMs<=sourceDurationMs&&outMs-inMs>=MIN,'Неверная обрезка аудио');
  assert(typeof volume==='number'&&Number.isFinite(volume)&&volume>=0&&volume<=1,'Неверная громкость аудио');
  const role=c.role??'audio';assert(['voice','audio'].includes(role),'Неверный тип аудио');
  const fadeInMs=c.fadeInMs??0,fadeOutMs=c.fadeOutMs??0,maxFade=Math.floor((outMs-inMs)/2);
  assert(integer(fadeInMs)&&integer(fadeOutMs)&&fadeInMs>=0&&fadeOutMs>=0&&fadeInMs<=maxFade&&fadeOutMs<=maxFade,'Плавность звука не может превышать половину дорожки');
  const ducking=c.ducking===false?false:undefined;return {id:c.id,mediaId:c.mediaId,sourceDurationMs,startMs,inMs,outMs,volume,muted:c.muted===true,role,...(fadeInMs?{fadeInMs}:{}),...(fadeOutMs?{fadeOutMs}:{}),...(ducking===false?{ducking:false}:{})};
 }
 function normalizeOverlay(c){
  assert(c&&typeof c.id==='string'&&c.id&&typeof c.mediaId==='string'&&c.mediaId&&['image','video'].includes(c.kind),'Неверное наложение');
  const {startMs,inMs,outMs}=c,sourceDurationMs=c.kind==='image'?null:c.sourceDurationMs;
  assert(integer(startMs)&&startMs>=0&&startMs<=86400000&&integer(inMs)&&integer(outMs)&&inMs>=0&&outMs-inMs>=MIN,'Неверное время наложения');
  if(c.kind==='video')assert(integer(sourceDurationMs)&&outMs<=sourceDurationMs,'Наложение выходит за длину видео');else assert(outMs-inMs<=MAX_IMAGE_CLIP_MS,'Слишком длинное наложение');
  const scale=c.scale??.32,opacity=c.opacity??1,anchor=c.anchor??'top-right',role=c.role??'pip';
  assert(Number.isFinite(scale)&&scale>=.1&&scale<=.9&&Number.isFinite(opacity)&&opacity>=0&&opacity<=1&&OVERLAY_ANCHORS.includes(anchor)&&['pip','logo'].includes(role),'Неверный размер или позиция наложения');
  const fadeInMs=c.fadeInMs??0,fadeOutMs=c.fadeOutMs??0,maxFade=Math.floor((outMs-inMs)/2);
  assert(integer(fadeInMs)&&integer(fadeOutMs)&&fadeInMs>=0&&fadeOutMs>=0&&fadeInMs<=maxFade&&fadeOutMs<=maxFade,'Плавность наложения не может превышать половину длительности');
  const keyframes=normalizeKeyframes(c.keyframes);return {id:c.id,mediaId:c.mediaId,kind:c.kind,sourceDurationMs,startMs,inMs,outMs,scale,opacity,anchor,role,...(fadeInMs?{fadeInMs}:{}),...(fadeOutMs?{fadeOutMs}:{}),...(keyframes?{keyframes}:{})};
 }
 function normalizeMark(c){
  assert(c&&typeof c.id==='string'&&c.id.length>0&&['spotlight','pointer','frame'].includes(c.kind),'Неверное выделение');
  assert(integer(c.startMs)&&integer(c.endMs)&&c.startMs>=0&&c.endMs-c.startMs>=MIN&&c.endMs<=86400000,'Неверное время выделения');
  const {x=.5,y=.5,x2=x,y2=y,size=.18,color='gold',opacity=.75}=c;
  assert([x,y,x2,y2].every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&Number.isFinite(size)&&size>=.06&&size<=.45&&Number.isFinite(opacity)&&opacity>=.1&&opacity<=1&&['gold','white','green','red'].includes(color),'Неверные параметры выделения');
  return {id:c.id,kind:c.kind,startMs:c.startMs,endMs:c.endMs,x,y,x2,y2,size,color,opacity};
 }
 function normalize(raw){
  assert(raw?.version===1&&Array.isArray(raw.clips)&&raw.clips.length<=MAX_CLIPS,'Некорректный видеотаймлайн');
  const clips=raw.clips.map(normalizeClip),ids=new Set(clips.map(c=>c.id));
  assert(ids.size===clips.length,'Повтор ID клипа');
  const audioClips=(raw.audioClips??[]);assert(Array.isArray(audioClips)&&audioClips.length<=LIMITS.MAX_AUDIO_CLIPS,'Слишком много аудиоклипов');
  const audio=audioClips.map(normalizeAudioClip);for(const c of audio){assert(!ids.has(c.id),'Повтор ID клипа');ids.add(c.id)}
  const rawTitles=raw.titleClips??[];assert(Array.isArray(rawTitles)&&rawTitles.length<=LIMITS.MAX_TITLES,'Слишком много титров');
  const titles=rawTitles.map(normalizeTitle);for(let i=0;i<titles.length;i++){const c=titles[i];assert(!ids.has(c.id),'Повтор ID клипа');ids.add(c.id);assert(!titles.slice(0,i).some(t=>t.position===c.position&&t.startMs<c.endMs&&c.startMs<t.endMs),'Два титра пересекаются в одной позиции')}
  const input=raw.overlayClips??[];assert(Array.isArray(input)&&input.length<=LIMITS.MAX_OVERLAYS,'Слишком много наложений');const overlays=input.map(normalizeOverlay);
  for(let i=0;i<overlays.length;i++){const c=overlays[i];assert(!ids.has(c.id),'Повтор ID клипа');ids.add(c.id);if(c.kind==='video')assert(!overlays.slice(0,i).some(x=>x.kind==='video'&&x.startMs<c.startMs+c.outMs-c.inMs&&c.startMs<x.startMs+x.outMs-x.inMs),'Одновременно допускается одно PIP-видео')}
  const inputMarks=raw.markClips??[];assert(Array.isArray(inputMarks)&&inputMarks.length<=LIMITS.MAX_MARKS,'Слишком много выделений');
  const marks=inputMarks.map(normalizeMark);for(const c of marks){assert(!ids.has(c.id),'Повтор ID клипа');ids.add(c.id);if(c.kind==='spotlight')assert(!marks.slice(0,marks.indexOf(c)).some(x=>x.kind==='spotlight'&&x.startMs<c.endMs&&c.startMs<x.endMs),'Одновременно допускается один прожектор')}
  return {version:1,clips,...(marks.length?{markClips:marks}:{}),...(audio.length?{audioClips:audio}:{}),...(titles.length?{titleClips:titles}:{}),...(overlays.length?{overlayClips:overlays}:{})};
 }
 const empty=()=>({version:1,clips:[]});
 const length=c=>Math.round((c.outMs-c.inMs)/(c.speed||1));
 function indexOf(t,id){const i=t.clips.findIndex(c=>c.id===id);assert(i>=0,'Клип не найден');return i;}
 function insert(raw,c,index){
  const t=normalize(raw);index=index??t.clips.length;
  assert(integer(index)&&index>=0&&index<=t.clips.length,'Неверная позиция вставки');
  t.clips.splice(index,0,normalizeClip(c));return normalize(t);
 }
 function remove(raw,id){const t=normalize(raw);t.clips.splice(indexOf(t,id),1);return t;}
 function move(raw,id,toIndex){
  const t=normalize(raw);
  assert(integer(toIndex)&&toIndex>=0&&toIndex<t.clips.length,'Неверная позиция');
  const [c]=t.clips.splice(indexOf(t,id),1);t.clips.splice(toIndex,0,c);return t;
 }
 function trim(raw,id,inMs,outMs){
  const t=normalize(raw),i=indexOf(t,id);t.clips[i]=normalizeClip({...t.clips[i],inMs,outMs});return t;
 }
 function transition(raw,id,type,durationMs=type==='cut'?0:DEFAULT_TRANSITION_MS){
  const t=normalize(raw),i=indexOf(t,id);t.clips[i]=normalizeClip({...t.clips[i],transition:{type,durationMs}});return t;
 }
 function audio(raw,id,volume,muted){
  const t=normalize(raw),i=indexOf(t,id);t.clips[i]=normalizeClip({...t.clips[i],volume,muted});return t;
 }
 function setSpeed(raw,id,speed){const t=normalize(raw),i=indexOf(t,id);assert(t.clips[i].kind==='video','Скорость применяется к видео');t.clips[i]=normalizeClip({...t.clips[i],speed});return t}
 function insertOverlay(raw,clip){const t=normalize(raw);return normalize({...t,overlayClips:[...(t.overlayClips||[]),clip]})}
 function updateOverlay(raw,id,patch){const t=normalize(raw),items=t.overlayClips||[],i=items.findIndex(c=>c.id===id);assert(i>=0,'Наложение не найдено');const c=items[i];items[i]=normalizeOverlay({...c,...patch,id:c.id,mediaId:c.mediaId,kind:c.kind,sourceDurationMs:c.sourceDurationMs,role:c.role});return normalize({...t,overlayClips:items})}
 function removeOverlay(raw,id){const t=normalize(raw),items=t.overlayClips||[],i=items.findIndex(c=>c.id===id);assert(i>=0,'Наложение не найдено');items.splice(i,1);return normalize({...t,overlayClips:items})}
 function insertMark(raw,c){const t=normalize(raw);return normalize({...t,markClips:[...(t.markClips||[]),c]})}
 function updateMark(raw,id,patch){const t=normalize(raw),items=t.markClips||[],i=items.findIndex(c=>c.id===id);assert(i>=0,'Выделение не найдено');items[i]=normalizeMark({...items[i],...patch,id});return normalize({...t,markClips:items})}
 function removeMark(raw,id){const t=normalize(raw),items=t.markClips||[],i=items.findIndex(c=>c.id===id);assert(i>=0,'Выделение не найдено');items.splice(i,1);return normalize({...t,markClips:items})}
 function markSamples(L,timeMs){
  if(timeMs>=L.durationMs)return [];
  return (L.markClips||[]).filter(c=>timeMs>=c.startMs&&timeMs<c.endMs).map(c=>{
   const local=timeMs-c.startMs,len=c.endMs-c.startMs,p=Math.min(1,local/Math.max(1,len-1)),ease=p*p*(3-2*p),fade=Math.min(180,len/4);
   return {...c,x:c.x+(c.x2-c.x)*ease,y:c.y+(c.y2-c.y)*ease,alpha:Math.min(1,local/fade,(len-local)/fade),pulse:.86+.14*Math.cos(local*Math.PI*2/900)};
  }).sort((a,b)=>Number(b.kind==='spotlight')-Number(a.kind==='spotlight'));
 }
 function overlaySamples(L,timeMs){
  if(timeMs>=L.durationMs)return [];
  return (L.overlayClips||[]).filter(c=>timeMs>=c.startMs&&timeMs<c.startMs+c.outMs-c.inMs).map(c=>{
   const len=c.outMs-c.inMs,local=timeMs-c.startMs,fi=c.fadeInMs||0,fo=c.fadeOutMs||0;
   const alpha=Math.min(1,fi?local/fi:1,fo?(len-local)/fo:1);
   return {...c,alpha:Math.max(0,Math.min(1,alpha)),mediaTimeMs:c.kind==='image'?0:c.inMs+local,...(c.keyframes?{motion:motionAt(c.keyframes,local/Math.max(1,len-1))}:{})};
  }).sort((a,b)=>Number(a.role==='logo')-Number(b.role==='logo'));
 }
 function overlayRect(sw,sh,w,h,c){const maxW=w*c.scale,maxH=h*c.scale,k=Math.min(maxW/sw,maxH/sh),width=sw*k,height=sh*k,margin=Math.min(w,h)*.04;
  const x=c.anchor==='center'?(w-width)/2:c.anchor.endsWith('left')?margin:w-width-margin,y=c.anchor==='center'?(h-height)/2:c.anchor.startsWith('top')?margin:h-height-margin;
  return {x,y,width,height};
 }
 function insertTitles(raw,titles){const t=normalize(raw);return normalize({...t,titleClips:[...(t.titleClips||[]),...titles]})}
 function setVisual(raw,id,visual){const t=normalize(raw),i=indexOf(t,id);t.clips[i]=normalizeClip({...t.clips[i],visual});return t}
 function insertTitle(raw,title){const t=normalize(raw);return normalize({...t,titleClips:[...(t.titleClips||[]),title]})}
 function updateTitle(raw,id,patch){const t=normalize(raw),titles=t.titleClips||[],i=titles.findIndex(c=>c.id===id);assert(i>=0,'Титр не найден');titles[i]=normalizeTitle({...titles[i],...patch,id});return normalize({...t,titleClips:titles})}
 function removeTitle(raw,id){const t=normalize(raw),titles=t.titleClips||[],i=titles.findIndex(c=>c.id===id);assert(i>=0,'Титр не найден');titles.splice(i,1);return normalize({...t,titleClips:titles})}
 function titleSamples(layout,timeMs){
  assert(integer(timeMs)&&timeMs>=0,'Неверное время титра');
  if(timeMs>=layout.durationMs)return [];
  return (layout.titleClips||[]).filter(t=>timeMs>=t.startMs&&timeMs<t.endMs).map(t=>{
   const fadeMs=t.fade?Math.min(250,Math.floor((t.endMs-t.startMs)/2)):0;
   const alpha=fadeMs?Math.min(1,(timeMs-t.startMs)/fadeMs,(t.endMs-timeMs)/fadeMs):1;
   return {...t,alpha};
  });
 }
 function visualRect(sw,sh,w,h,visual={},progress=0){
  assert([sw,sh,w,h].every(x=>Number.isFinite(x)&&x>0),'Неверные размеры кадра');
  const fit=visual?.fit??'cover',motion=visual?.keyframes?'none':(visual?.motion??'none'),p=Math.max(0,Math.min(1,progress)),smooth=p*p*(3-2*p);
  const base=fit==='contain'?Math.min(w/sw,h/sh):Math.max(w/sw,h/sh);
  let zoom=1,dx=0,dy=0;
  if(motion==='zoom-in')zoom=1+.18*smooth;
  if(motion==='zoom-out')zoom=1+.18*(1-smooth);
  if(motion.startsWith('pan-'))zoom=1.18;
  const width=sw*base*zoom,height=sh*base*zoom;
  const panX=Math.max(0,Math.min((width-w)/2,w*.09)),panY=Math.max(0,Math.min((height-h)/2,h*.09));
  if(motion==='pan-left')dx=panX*(1-2*smooth);
  if(motion==='pan-right')dx=panX*(2*smooth-1);
  if(motion==='pan-up')dy=panY*(1-2*smooth);
  if(motion==='pan-down')dy=panY*(2*smooth-1);
  return {x:(w-width)/2+dx,y:(h-height)/2+dy,width,height};
 }
 function split(raw,id,sourceMs,newId){
  const t=normalize(raw),i=indexOf(t,id),c=t.clips[i];
  assert(integer(sourceMs)&&sourceMs-c.inMs>=MIN&&c.outMs-sourceMs>=MIN,'Разделить можно внутри клипа');
  const a=normalizeClip({...c,outMs:sourceMs});
  const b=normalizeClip({...c,id:newId,inMs:sourceMs,transition:{type:'cut',durationMs:0}});
  t.clips.splice(i,1,a,b);return normalize(t);
 }
 function insertAudio(raw,clip){const t=normalize(raw);return normalize({...t,audioClips:[...(t.audioClips||[]),normalizeAudioClip(clip)]})}
 function updateAudio(raw,id,patch){const t=normalize(raw),audio=t.audioClips||[],i=audio.findIndex(c=>c.id===id);assert(i>=0,'Аудиоклип не найден');const c=audio[i];audio[i]=normalizeAudioClip({...c,...patch,id:c.id,mediaId:c.mediaId,sourceDurationMs:c.sourceDurationMs,role:c.role});return normalize({...t,audioClips:audio})}
 function removeAudio(raw,id){const t=normalize(raw),audio=t.audioClips||[],i=audio.findIndex(c=>c.id===id);assert(i>=0,'Аудиоклип не найден');audio.splice(i,1);return normalize({...t,audioClips:audio})}
 const DUCK_FACTOR=.28,DUCK_ATTACK_MS=120,DUCK_RELEASE_MS=320;
 function mergeVoiceRanges(clips,limitMs){
  const raw=clips.filter(v=>v.role==='voice'&&!v.muted&&v.volume>0).map(v=>[Math.max(0,v.startMs),Math.min(limitMs,v.startMs+v.outMs-v.inMs)]).filter(([s,e])=>e>s).sort((a,b)=>a[0]-b[0]);
  const merged=[];for(const r of raw){const prev=merged.at(-1);if(prev&&r[0]<=prev[1]+DUCK_ATTACK_MS+DUCK_RELEASE_MS)prev[1]=Math.max(prev[1],r[1]);else merged.push([...r])}
  return merged;
 }
 function duckMultiplierAt(absMs,voiceRanges){
  let m=1;for(const [vs,ve] of voiceRanges){
   if(absMs>=vs&&absMs<=ve)return DUCK_FACTOR;
   if(absMs>=vs-DUCK_ATTACK_MS&&absMs<vs)m=Math.min(m,1-(1-DUCK_FACTOR)*((absMs-(vs-DUCK_ATTACK_MS))/DUCK_ATTACK_MS));
   else if(absMs>ve&&absMs<=ve+DUCK_RELEASE_MS)m=Math.min(m,DUCK_FACTOR+(1-DUCK_FACTOR)*((absMs-ve)/DUCK_RELEASE_MS));
  }return m;
 }
 function audioSegments(cachedLayout,timeMs){
  assert(integer(timeMs)&&timeMs>=0,'Неверное время аудио');
  const allClips=cachedLayout.audioClips||[],voiceRanges=mergeVoiceRanges(allClips,cachedLayout.durationMs);
  return allClips.flatMap(c=>{
   const end=Math.min(cachedLayout.durationMs,c.startMs+c.outMs-c.inMs),start=Math.max(timeMs,c.startMs);
   if(c.muted||c.volume===0||start>=end)return [];
   const seg={id:c.id,mediaId:c.mediaId,delayMs:start-timeMs,offsetMs:c.inMs+start-c.startMs,durationMs:end-start,volume:c.volume};
   const useDuck=c.role==='audio'&&c.ducking!==false&&voiceRanges.length>0;
   if(c.fadeInMs||c.fadeOutMs||useDuck){
    const len=c.outMs-c.inMs,inLen=c.fadeInMs||0,outLen=c.fadeOutMs||0,local=start-c.startMs,last=end-c.startMs;
    const baseGain=x=>c.volume*Math.min(1,inLen?x/inLen:1,outLen?(len-x)/outLen:1);
    const pts=[local,last];
    if(inLen>local&&inLen<last)pts.push(inLen);
    if(len-outLen>local&&len-outLen<last)pts.push(len-outLen);
    if(useDuck)for(const [vs,ve] of voiceRanges){
     for(const abs of [vs-DUCK_ATTACK_MS,vs,ve,ve+DUCK_RELEASE_MS]){
      const lx=abs-c.startMs;if(lx>local&&lx<last)pts.push(lx);
     }
    }
    const uniq=[...new Set(pts)].sort((a,b)=>a-b);
    seg.gainPoints=uniq.map(x=>({delayMs:x-local,value:+(baseGain(x)*(useDuck?duckMultiplierAt(c.startMs+x,voiceRanges):1)).toFixed(4)}));
   }return [seg];
  });
 }
 function layout(raw){
  const t=normalize(raw),items=[];
  let endMs=0;
  for(const c of t.clips){
   const prev=items.at(-1);
   // Limiting both sides to half the clip avoids triple overlaps, even after edits.
   const effectiveDurationMs=prev&&c.transition.type!=='cut'?Math.min(c.transition.durationMs,Math.floor(length(prev.clip)/2),Math.floor(length(c)/2)):0;
   const startMs=endMs-effectiveDurationMs;
   endMs=startMs+length(c);
   Object.freeze(c.transition);if(c.visual)Object.freeze(c.visual);Object.freeze(c);
   items.push(Object.freeze({clip:c,startMs,endMs,transitionDurationMs:effectiveDurationMs}));
  }
  const audio=(t.audioClips||[]).map(c=>Object.freeze(c));
  const marks=(t.markClips||[]).map(c=>Object.freeze(c)),titles=(t.titleClips||[]).map(c=>Object.freeze(c)),overlays=(t.overlayClips||[]).map(c=>Object.freeze(c));return Object.freeze({durationMs:endMs,items:Object.freeze(items),...(marks.length?{markClips:Object.freeze(marks)}:{}),...(audio.length?{audioClips:Object.freeze(audio)}:{}),...(titles.length?{titleClips:Object.freeze(titles)}:{}),...(overlays.length?{overlayClips:Object.freeze(overlays)}:{})});
 }
 function sampleAt(raw,timeMs){return sampleLayoutAt(layout(raw),timeMs);}
 function sampleLayoutAt(cachedLayout,timeMs){
  assert(integer(timeMs)&&timeMs>=0,'Неверное время');
  assert(cachedLayout&&integer(cachedLayout.durationMs)&&Array.isArray(cachedLayout.items),'Неверный кэш таймлайна');
  const {items,durationMs}=cachedLayout;
  if(timeMs>=durationMs)return {kind:'end',layers:[],durationMs};
  // Find the latest clip start with binary search. At most its predecessor overlaps.
  let lo=0,hi=items.length;
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(items[mid].startMs<=timeMs)lo=mid+1;else hi=mid;}
  const i=lo-1,cur=items[i],prev=items[i-1];
  assert(cur&&timeMs<cur.endMs,'Кэш таймлайна повреждён');
  const active=prev&&timeMs<prev.endMs?[prev,cur]:[cur];
  const sample=x=>{const sourceMs=Math.min(x.clip.outMs-1,x.clip.inMs+Math.floor((timeMs-x.startMs)*(x.clip.speed||1)));return {id:x.clip.id,mediaId:x.clip.mediaId,kind:x.clip.kind,sourceMs,mediaTimeMs:x.clip.kind==='image'?0:sourceMs,opacity:1,translateX:0,gain:x.clip.muted?0:x.clip.volume,...(x.clip.speed?{playbackRate:x.clip.speed}:{}),...(x.clip.visual?{visual:x.clip.visual,visualProgress:Math.max(0,Math.min(1,(timeMs-x.startMs)/Math.max(1,x.endMs-x.startMs-1)))}:{})};};
  const layers=active.map(sample);
  if(layers.length===1)return {kind:'single',layers,durationMs};
  assert(layers.length===2,'Ошибка пересечения клипов');
  const incoming=active[1],p=(timeMs-incoming.startMs)/incoming.transitionDurationMs,type=incoming.clip.transition.type;
  const [a,b]=layers;
  a.gain*=1-p;b.gain*=p;
  if(type==='dissolve'){
   // Layers composited from bottom to top over an opaque black background.
   b.opacity=p;
  }else if(type==='dip-black'){a.opacity=Math.max(0,1-2*p);b.opacity=Math.max(0,2*p-1);}
  else if(type==='slide-left'){a.translateX=-p;b.translateX=1-p;}
  else if(type==='slide-up'){const q=p*p*(3-2*p);a.translateY=-q;b.translateY=1-q;}
  else if(type==='flip-x'||type==='flip-y'||type==='fold'){
   const q=p*p*(3-2*p),outgoing=q<.5,axis=type==='flip-y'?'scaleY':'scaleX';
   a.opacity=outgoing?1:0;b.opacity=outgoing?0:1;
   const k=Math.max(.001,Math.abs(Math.cos(Math.PI*q)));
   a[axis]=b[axis]=k;
   if(type==='fold'){a.skewY=.28*(1-k);b.skewY=-.28*(1-k);}
  }else if(type==='zoom-punch'){
   const q=p*p*(3-2*p);a.scaleX=a.scaleY=1+.30*q;b.scaleX=b.scaleY=.72+.28*q;b.opacity=q;
  }
  return {kind:type,progress:p,layers,durationMs};
 }
 // Preserve the actual voice timeline; fit still images evenly to its end.
 // Do not trim video sources, reposition narration or cut existing titles/overlays.
 function fitClipsToVoice(raw,{gapMs=350,tailMs=600}={}){
  const t=normalize(raw);
  assert(integer(gapMs)&&gapMs>=0&&gapMs<=3000&&integer(tailMs)&&tailMs>=0&&tailMs<=5000,'Неверные паузы автоподгона');
  const voices=(t.audioClips||[]).filter(a=>a.role==='voice'&&!a.muted&&a.volume>0);
  assert(t.clips.length>0&&voices.length>0,'Нужны и кадры, и голосовые дорожки');
  assert(t.clips.every(c=>c.kind==='image'),'Автоподгон доступен для фотослайдов; видео обрезайте вручную');
  const target=Math.max(...voices.map(v=>v.startMs+v.outMs-v.inMs+tailMs),...(t.titleClips||[]).map(c=>c.endMs),...(t.markClips||[]).map(c=>c.endMs),...(t.overlayClips||[]).map(c=>c.startMs+c.outMs-c.inMs));
  const candidate=ms=>({...t,clips:t.clips.map(c=>({...c,inMs:0,outMs:ms}))});
  assert(layout(candidate(MAX_IMAGE_CLIP_MS)).durationMs>=target,'Голос слишком длинный для этих слайдов');
  let lo=MIN,hi=MAX_IMAGE_CLIP_MS;
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(layout(candidate(mid)).durationMs>=target)hi=mid;else lo=mid+1}
  return normalize(candidate(lo));
 }
 // Templates never move existing timeline timestamps: extend previous source only
 // when there is enough material and the resulting overlap exactly compensates.
 function applyMotionTemplate(raw,style='pulse'){
  assert(['pulse','clean'].includes(style),'Неизвестный стиль монтажа');
  let t=normalize(raw);const motion=style==='pulse'?['zoom-in','pan-right','zoom-out','pan-up','pan-left']:['zoom-in','zoom-out','pan-left','pan-right'];
  const transitions=style==='pulse'?['zoom-punch','flip-x','slide-up','fold','flip-y']:['dissolve','slide-left','dip-black'];
  for(let i=0;i<t.clips.length;i++){
   const c=t.clips[i];if(!c.visual){
    const direction=i%2===0?1:-1;const k=style==='pulse'?(i===0?[{at:0,scale:.86,rotation:-5,opacity:1},{at:.22,scale:1.04,rotation:0,easing:'ease-out'},{at:1,scale:1.10,rotation:0}]:[{at:0,x:direction*.035,y:-.015,scale:.96,rotation:direction*2},{at:.20,x:0,y:0,scale:1.02,rotation:0,easing:'ease-out'},{at:1,x:-direction*.035,y:.02,scale:1.10,rotation:0}]):undefined;
    t=setVisual(t,c.id,{fit:'contain',motion:motion[i%motion.length],background:'cinematic',...(k?{keyframes:k}:{})});
   }
   if(!i||t.clips[i].transition.type!=='cut')continue;
   const original=layout(t),a=t.clips[i-1],b=t.clips[i],dur=Math.min(style==='pulse'?450:300,Math.floor(length(b)/2),Math.floor(length(a)/2));
   if(dur<MIN)continue;
   const newOut=a.outMs+Math.round(dur*(a.speed||1));
   try{
    let n=trim(t,a.id,a.inMs,newOut);n=transition(n,b.id,transitions[(i-1)%transitions.length],dur);
    const l=layout(n);if(l.durationMs===original.durationMs&&l.items.every((it,j)=>it.startMs===original.items[j].startMs))t=n;
   }catch{} // Full-length video source: preserve clip and cut.
  }
  return t;
 }
 // Beat-grid snapping changes only adjacent source out-points, keeping overall
 // duration and every other existing cut fixed. No changes to music/voice/titles.
 function snapToBeats(raw,beats,{maxShiftMs=350}={}){
  let t=normalize(raw);assert(integer(maxShiftMs)&&maxShiftMs>=1&&maxShiftMs<=600,'Неверный допуск');
  assert(Array.isArray(beats)&&beats.length<=2000&&beats.every((b,i)=>integer(b)&&b>=0&&(!i||b>beats[i-1])),'Неверная сетка ударов');
  let moved=0,matched=0,skipped=0;
  for(let i=1;i<t.clips.length;i++){
   const l=layout(t),pos=l.items[i].startMs;
   const near=beats.filter(b=>Math.abs(b-pos)<=maxShiftMs).sort((a,b)=>Math.abs(a-pos)-Math.abs(b-pos)||a-b);
   if(!near.length){skipped++;continue}
   const delta=near[0]-pos;if(Math.abs(delta)<=2){matched++;continue}
   const a=t.clips[i-1],b=t.clips[i];
   try{
    let n=trim(t,a.id,a.inMs,a.outMs+Math.round(delta*(a.speed||1)));
    n=trim(n,b.id,b.inMs,b.outMs-Math.round(delta*(b.speed||1)));
    const nl=layout(n);
    if(nl.durationMs!==l.durationMs||Math.abs(nl.items[i].startMs-near[0])>2||nl.items.some((it,j)=>j!==i&&it.startMs!==l.items[j].startMs)||length(n.clips[i-1])<300||length(n.clips[i])<300){skipped++;continue}
    t=n;moved++;
   }catch{skipped++}
  }
  return {timeline:t,moved,matched,skipped};
 }
 return Object.freeze({TYPES,LIMITS,VISUAL_MOTIONS,VISUAL_FITS,SPEEDS,FILTERS,OVERLAY_ANCHORS,EASINGS,motionAt,applyMotionTemplate,snapToBeats,empty,normalize,insert,remove,move,trim,split,transition,audio,insertAudio,updateAudio,removeAudio,audioSegments,fitClipsToVoice,setVisual,setSpeed,insertMark,updateMark,removeMark,markSamples,insertOverlay,updateOverlay,removeOverlay,overlaySamples,overlayRect,insertTitle,insertTitles,updateTitle,removeTitle,titleSamples,visualRect,layout,sampleAt,sampleLayoutAt});
});
