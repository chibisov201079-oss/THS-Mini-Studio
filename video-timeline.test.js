const assert=require('node:assert/strict');
const test=require('node:test');
const v=require('./video-timeline.js');
const clip=(id,inMs=0,outMs=6000)=>({id,mediaId:'src-'+id,sourceDurationMs:12000,inMs,outMs});
const two=()=>v.insert(v.insert(v.empty(),clip('a')),clip('b',2000,8000));
test('insert and cut: contiguous timeline, original offsets',()=>{const t=two();assert.equal(v.layout(t).durationMs,12000);assert.equal(v.sampleAt(t,5999).layers[0].sourceMs,5999);assert.equal(v.sampleAt(t,6000).layers[0].sourceMs,2000);assert.equal(v.sampleAt(t,12000).kind,'end');});
test('trim non-destructively and reject invalid range',()=>{const t=two(),u=v.trim(t,'a',1000,5000);assert.equal(v.layout(u).durationMs,10000);assert.equal(v.layout(t).durationMs,12000);assert.equal(v.sampleAt(u,0).layers[0].sourceMs,1000);assert.throws(()=>v.trim(t,'a',0,12001));});
test('split preserves full source ranges and no overlap',()=>{const t=two(),u=v.split(t,'b',4500,'b2');assert.equal(v.layout(u).durationMs,12000);assert.equal(u.clips[2].mediaId,'src-b');assert.equal(v.sampleAt(u,8500).layers[0].sourceMs,4500);assert.throws(()=>v.split(t,'b',2001,'c'));assert.throws(()=>v.split(t,'b',4500,'a'));});
test('remove, insert, move and keep immutable input',()=>{const t=two(),u=v.insert(t,clip('c',1000,3000),1);assert.deepEqual(u.clips.map(x=>x.id),['a','c','b']);assert.deepEqual(v.move(u,'b',0).clips.map(x=>x.id),['b','a','c']);assert.deepEqual(v.remove(u,'c'),t);});
test('dissolve uses overlap and two source positions',()=>{const t=v.transition(two(),'b','dissolve',1000);assert.equal(v.layout(t).durationMs,11000);const s=v.sampleAt(t,5500);assert.equal(s.kind,'dissolve');assert.deepEqual(s.layers.map(x=>x.sourceMs),[5500,2500]);assert.deepEqual(s.layers.map(x=>x.opacity),[1,.5]);assert.deepEqual(s.layers.map(x=>x.gain),[.5,.5]);});
test('dip to black midpoint and slide positions',()=>{const t=v.transition(two(),'b','dip-black',1000);assert.deepEqual(v.sampleAt(t,5500).layers.map(x=>x.opacity),[0,0]);const s=v.transition(t,'b','slide-left',1000);assert.deepEqual(v.sampleAt(s,5500).layers.map(x=>x.translateX),[-.5,.5]);});
test('short clips clamp overlap; cannot have three active',()=>{let t=v.empty();for(let i=0;i<4;i++){t=v.insert(t,clip('c'+i,0,400));t=v.transition(t,'c'+i,'dissolve',2000);}assert.equal(v.layout(t).durationMs,1000);for(let i=0;i<1000;i++)assert.ok(v.sampleAt(t,i).layers.length<=2);});
test('mute and volume survive serialization',()=>{const t=v.audio(two(),'a',.3,true);assert.equal(v.sampleAt(t,0).layers[0].gain,0);assert.deepEqual(v.normalize(JSON.parse(JSON.stringify(t))),t);assert.throws(()=>v.audio(t,'a',2,false));});
test('validate IDs, limits and unknown transitions',()=>{assert.throws(()=>v.insert(two(),clip('a')));assert.throws(()=>v.transition(two(),'b','magic',200));assert.throws(()=>v.transition(two(),'b','dissolve',2001));assert.throws(()=>v.sampleAt(two(),-1));assert.throws(()=>v.normalize({version:0,clips:[]}));});

test('image can extend, split and remain silent without fake source length',()=>{
 const p={id:'p',mediaId:'photo',kind:'image',inMs:0,outMs:3000};
 const start=v.insert(v.empty(),p),extended=v.trim(start,'p',0,6000);
 assert.equal(start.clips[0].sourceDurationMs,null);assert.equal(v.layout(extended).durationMs,6000);
 const split=v.split(extended,'p',2500,'p2');assert.equal(v.layout(split).durationMs,6000);
 const s=v.sampleAt(split,4000).layers[0];assert.equal(s.kind,'image');assert.equal(s.sourceMs,4000);assert.equal(s.mediaTimeMs,0);assert.equal(s.gain,0);
 assert.equal(v.audio(start,'p',1,false).clips[0].muted,true);
 assert.throws(()=>v.trim(start,'p',0,v.LIMITS.MAX_IMAGE_CLIP_MS+1));
});
test('exported limits and default transitions',()=>{
 assert.equal(v.LIMITS.MIN_CLIP_MS,100);
 assert.equal(v.LIMITS.MAX_CLIPS,100);
 assert.equal(v.LIMITS.MAX_TRANSITION_MS,2000);
 assert.equal(v.LIMITS.DEFAULT_TRANSITION_MS,400);
 assert.equal(v.transition(two(),'b','dissolve').clips[1].transition.durationMs,400);
 assert.equal(v.transition(two(),'b','cut').clips[1].transition.durationMs,0);
 assert.ok(Object.isFrozen(v.LIMITS));
});
test('cached sampling matches full sampling at cut, overlap and end',()=>{
 let t=two();t=v.transition(t,'b','slide-left',500);
 t=v.insert(t,{id:'photo',mediaId:'still',kind:'image',inMs:0,outMs:1700});
 t=v.transition(t,'photo','dip-black',400);
 const l=v.layout(t);
 assert.ok(Object.isFrozen(l));assert.ok(Object.isFrozen(l.items));assert.ok(Object.isFrozen(l.items[0].clip));
 for(const x of [0,5499,5500,5499+250,5999,6000,10999,11099,11100,l.durationMs-1,l.durationMs,l.durationMs+1]){
  assert.deepEqual(v.sampleLayoutAt(l,x),v.sampleAt(t,x));
 }
 assert.equal(v.sampleLayoutAt(v.layout(v.empty()),0).kind,'end');
 assert.throws(()=>v.sampleLayoutAt(null,0));
});
test('legacy clip kind defaults to video; invalid media kind fails',()=>{
 assert.equal(two().clips[0].kind,'video');
 assert.throws(()=>v.insert(v.empty(),{...clip('x'),kind:'audio'}));
});

test('binary cached lookup agrees with independent interval scan on mixed timeline',()=>{
 let timeline=v.empty();
 for(let i=0;i<18;i++){
  const kind=i%3===0?'image':'video',duration=100+((i*137)%900);
  timeline=v.insert(timeline,{id:'x'+i,mediaId:'m'+i,kind,sourceDurationMs:12000,inMs:i*10,outMs:i*10+duration});
  timeline=v.transition(timeline,'x'+i,v.TYPES[i%4],250);
 }
 const l=v.layout(timeline);
 for(let ms=0;ms<l.durationMs;ms+=7){
  const expected=l.items.filter(x=>x.startMs<=ms&&ms<x.endMs);
  const actual=v.sampleLayoutAt(l,ms);
  assert.deepEqual(actual.layers.map(x=>x.id),expected.map(x=>x.clip.id));
  assert.deepEqual(actual.layers.map(x=>x.sourceMs),expected.map(x=>x.clip.inMs+ms-x.startMs));
 }
});
