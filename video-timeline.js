/* THS Mini Studio v0.6 — non-destructive video timeline kernel.
 * Pure functions, integer milliseconds, no DOM, files, or network.
 * The UI/renderer must verify source duration and media IDs before use. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.ThsVideoTimeline=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const TYPES=Object.freeze(['cut','dissolve','dip-black','slide-left']);
 const LIMITS=Object.freeze({MIN_CLIP_MS:100,MAX_CLIPS:100,MAX_TRANSITION_MS:2000,DEFAULT_TRANSITION_MS:400,MAX_IMAGE_CLIP_MS:600000,MAX_AUDIO_CLIPS:16,MAX_AUDIO_SOURCE_MS:300000});
 const {MIN_CLIP_MS:MIN,MAX_CLIPS,MAX_TRANSITION_MS:MAX_TRANSITION,DEFAULT_TRANSITION_MS,MAX_IMAGE_CLIP_MS}=LIMITS;
 const assert=(condition,message)=>{if(!condition)throw Error(message)};
 const integer=(x)=>Number.isSafeInteger(x);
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
  return {id:c.id,mediaId:c.mediaId,kind,sourceDurationMs,inMs,outMs,transition:{type:t.type,durationMs:t.type==='cut'?0:t.durationMs},volume:kind==='image'?0:volume,muted:kind==='image'||c.muted===true};
 }
 function normalizeAudioClip(c){
  assert(c&&typeof c.id==='string'&&c.id.length>0&&typeof c.mediaId==='string'&&c.mediaId.length>0,'Неверная аудиодорожка');
  const {startMs,inMs,outMs,sourceDurationMs}=c,volume=c.volume??1;
  assert(integer(startMs)&&startMs>=0&&startMs<=86400000,'Неверное начало звуковой дорожки');
  assert(integer(sourceDurationMs)&&sourceDurationMs>=MIN&&sourceDurationMs<=LIMITS.MAX_AUDIO_SOURCE_MS&&integer(inMs)&&integer(outMs)&&inMs>=0&&outMs<=sourceDurationMs&&outMs-inMs>=MIN,'Неверная обрезка аудио');
  assert(typeof volume==='number'&&Number.isFinite(volume)&&volume>=0&&volume<=1,'Неверная громкость аудио');
  const role=c.role??'audio';assert(['voice','audio'].includes(role),'Неверный тип аудио');
  return {id:c.id,mediaId:c.mediaId,sourceDurationMs,startMs,inMs,outMs,volume,muted:c.muted===true,role};
 }
 function normalize(raw){
  assert(raw?.version===1&&Array.isArray(raw.clips)&&raw.clips.length<=MAX_CLIPS,'Некорректный видеотаймлайн');
  const clips=raw.clips.map(normalizeClip),ids=new Set(clips.map(c=>c.id));
  assert(ids.size===clips.length,'Повтор ID клипа');
  const audioClips=(raw.audioClips??[]);assert(Array.isArray(audioClips)&&audioClips.length<=LIMITS.MAX_AUDIO_CLIPS,'Слишком много аудиоклипов');
  const audio=audioClips.map(normalizeAudioClip);for(const c of audio){assert(!ids.has(c.id),'Повтор ID клипа');ids.add(c.id)}
  return audio.length?{version:1,clips,audioClips:audio}:{version:1,clips};
 }
 const empty=()=>({version:1,clips:[]});
 const length=c=>c.outMs-c.inMs;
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
 function audioSegments(cachedLayout,timeMs){
  assert(integer(timeMs)&&timeMs>=0,'Неверное время аудио');return (cachedLayout.audioClips||[]).flatMap(c=>{
   const end=Math.min(cachedLayout.durationMs,c.startMs+c.outMs-c.inMs),start=Math.max(timeMs,c.startMs);
   if(c.muted||c.volume===0||start>=end)return [];
   return [{id:c.id,mediaId:c.mediaId,delayMs:start-timeMs,offsetMs:c.inMs+start-c.startMs,durationMs:end-start,volume:c.volume}];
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
   Object.freeze(c.transition);Object.freeze(c);
   items.push(Object.freeze({clip:c,startMs,endMs,transitionDurationMs:effectiveDurationMs}));
  }
  const audio=(t.audioClips||[]).map(c=>Object.freeze(c));
  return Object.freeze({durationMs:endMs,items:Object.freeze(items),...(audio.length?{audioClips:Object.freeze(audio)}:{})});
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
  const sample=x=>{const sourceMs=x.clip.inMs+timeMs-x.startMs;return {id:x.clip.id,mediaId:x.clip.mediaId,kind:x.clip.kind,sourceMs,mediaTimeMs:x.clip.kind==='image'?0:sourceMs,opacity:1,translateX:0,gain:x.clip.muted?0:x.clip.volume};};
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
  return {kind:type,progress:p,layers,durationMs};
 }
 return Object.freeze({TYPES,LIMITS,empty,normalize,insert,remove,move,trim,split,transition,audio,insertAudio,updateAudio,removeAudio,audioSegments,layout,sampleAt,sampleLayoutAt});
});
