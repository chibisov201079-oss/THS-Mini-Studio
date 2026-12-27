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
 const MIN=100, MAX_CLIPS=100, MAX_TRANSITION=2000;
 const assert=(condition,message)=>{if(!condition)throw Error(message)};
 const integer=(x)=>Number.isSafeInteger(x);
 function normalizeClip(c){
  assert(c&&typeof c==='object','Неверный клип');
  assert(typeof c.id==='string'&&c.id.length>0,'Нет ID клипа');
  assert(typeof c.mediaId==='string'&&c.mediaId.length>0,'Нет исходного видео');
  const {sourceDurationMs,inMs,outMs}=c;
  assert(integer(sourceDurationMs)&&integer(inMs)&&integer(outMs)&&sourceDurationMs>=MIN&&inMs>=0&&outMs<=sourceDurationMs&&outMs-inMs>=MIN,'Некорректный диапазон клипа');
  const t=c.transition??{type:'cut',durationMs:0};
  assert(TYPES.includes(t.type)&&integer(t.durationMs)&&t.durationMs>=0&&t.durationMs<=MAX_TRANSITION,'Некорректный переход');
  const volume=c.volume??1;
  assert(typeof volume==='number'&&Number.isFinite(volume)&&volume>=0&&volume<=1,'Некорректная громкость');
  return {id:c.id,mediaId:c.mediaId,sourceDurationMs,inMs,outMs,transition:{type:t.type,durationMs:t.type==='cut'?0:t.durationMs},volume,muted:c.muted===true};
 }
 function normalize(raw){
  assert(raw?.version===1&&Array.isArray(raw.clips)&&raw.clips.length<=MAX_CLIPS,'Некорректный видеотаймлайн');
  const clips=raw.clips.map(normalizeClip),ids=new Set(clips.map(c=>c.id));
  assert(ids.size===clips.length,'Повтор ID клипа');
  return {version:1,clips};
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
 function transition(raw,id,type,durationMs){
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
 function layout(raw){
  const t=normalize(raw),items=[];
  let endMs=0;
  for(const c of t.clips){
   const prev=items.at(-1);
   // Limiting both sides to half the clip avoids triple overlaps, even after edits.
   const effectiveDurationMs=prev&&c.transition.type!=='cut'?Math.min(c.transition.durationMs,Math.floor(length(prev.clip)/2),Math.floor(length(c)/2)):0;
   const startMs=endMs-effectiveDurationMs;
   endMs=startMs+length(c);
   items.push({clip:c,startMs,endMs,transitionDurationMs:effectiveDurationMs});
  }
  return {durationMs:endMs,items};
 }
 function sampleAt(raw,timeMs){
  assert(integer(timeMs)&&timeMs>=0,'Неверное время');
  const {items,durationMs}=layout(raw);
  if(timeMs>=durationMs)return {kind:'end',layers:[],durationMs};
  const active=items.filter(x=>x.startMs<=timeMs&&timeMs<x.endMs);
  const sample=x=>({id:x.clip.id,mediaId:x.clip.mediaId,sourceMs:x.clip.inMs+timeMs-x.startMs,opacity:1,translateX:0,gain:x.clip.muted?0:x.clip.volume});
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
 return Object.freeze({TYPES,empty,normalize,insert,remove,move,trim,split,transition,audio,layout,sampleAt});
});
